import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";
import {
  account,
  begin,
  authorize,
  callback,
  token,
  disconnect,
} from "../src/account.ts";
import { clean, digest, now, sql } from "../src/core.ts";
import { open } from "../src/vault.ts";
import { env, intercept, grant, flow, linked } from "./support.mjs";

test("a code, browser cookie and single-use state bind a link", async (t) => {
  const e = env(),
    calls = intercept(t, () => grant());
  const { url } = await begin(e, "9", "basic");
  const form = new URL(url).searchParams;
  form.set("pin", "invalid");
  await assert.rejects(
    authorize(
      e,
      new Request(url, {
        method: "POST",
        headers: { origin: e.PUBLIC_URL },
        body: form,
      }),
    ),
    /Invalid code/,
  );
  const req = await flow(e);
  await assert.rejects(callback(e, new Request(req.url)), /connect/);
  await assert.rejects(
    callback(
      e,
      new Request(req.url, {
        headers: { cookie: "__Host-pace=" + "a".repeat(64) },
      }),
    ),
    /expired/,
  );
  await callback(e, req);
  await assert.rejects(callback(e, req), /expired/);
  assert.equal(calls.length, 1);
  const row = await account(e, "9");
  assert.equal(row.scopes, "read,activity:read");
  assert.doesNotMatch(JSON.stringify(row), /access-value|refresh-value/);
  await assert.rejects(open(e, "8:23", row.vault));
});
test("denial, expired state and an absent activity scope stop before exchange", async (t) => {
  const e = env(),
    calls = intercept(t, () => grant());
  for (const param of ["code", "scope"]) {
    const req = await flow(e);
    const url = new URL(req.url);
    url.searchParams.delete(param);
    await assert.rejects(
      callback(e, new Request(url, { headers: req.headers })),
      /Allow activity/,
    );
  }
  const req = await flow(e);
  await sql(e, "UPDATE links SET expires=?", now() - 1).run();
  await assert.rejects(callback(e, req), /expired/);
  await clean(e);
  assert.equal(await sql(e, "SELECT * FROM links").first(), null);
  assert.equal(calls.length, 0);
});
test("one athlete cannot link to two Discord accounts", async (t) => {
  const e = env();
  intercept(t, () => grant());
  await linked(e);
  await assert.rejects(callback(e, await flow(e, "10")), /Disconnect/);
  assert.equal(await account(e, "10"), null);
  assert.equal((await account(e, "9")).athlete, "23");
});
test("one refresh lease rotates both tokens and protects the next request", async (t) => {
  const e = env();
  const calls = intercept(t, (_, opts) =>
    opts.body.has("code")
      ? grant(23, 30)
      : Response.json({
          expires_at: now() + 7200,
          access_token: "new",
          refresh_token: "rotated",
        }),
  );
  const a = await linked(e);
  const result = await Promise.allSettled([
    token(e, { ...a }),
    token(e, { ...a }),
  ]);
  assert.ok(result.some((x) => x.value === "new"));
  const current = await account(e, "9");
  assert.equal(await token(e, current), "new");
  assert.equal((await open(e, "9:23", current.vault)).refresh_token, "rotated");
  assert.equal(calls.length, 2);
});
test("disconnect erases records even on a revoke failure", async (t) => {
  const e = env(),
    calls = intercept(t, (url) =>
      url.endsWith("/token") ? grant() : new Response(null, { status: 503 }),
    );
  await linked(e);
  const req = await flow(e);
  assert.match(await disconnect(e, "9"), /Revoke access/);
  assert.ok(calls.at(-1).url.endsWith("/oauth/revoke"));
  assert.equal(await account(e, "9"), null);
  await assert.rejects(callback(e, req), /expired/);
});
test("webhook handshake and deauthorization require the private path", async (t) => {
  const e = env();
  intercept(t, () => grant());
  await linked(e);
  const path = e.PUBLIC_URL + "/hooks/" + (await digest(e.HOOK_KEY));
  const handshake = await worker.fetch(
    new Request(
      path +
        "?hub.mode=subscribe&hub.verify_token=" +
        e.HOOK_KEY +
        "&hub.challenge=ok",
    ),
    e,
    {},
  );
  assert.deepEqual(await handshake.json(), { "hub.challenge": "ok" });
  const send = (url, type) =>
    worker.fetch(
      new Request(url, {
        method: "POST",
        body: JSON.stringify({
          object_id: 23,
          owner_id: 23,
          object_type: type,
          aspect_type: "update",
          updates: { authorized: "false" },
        }),
      }),
      e,
      {},
    );
  assert.equal((await send(path + "bad", "athlete")).status, 404);
  await send(path, "activity");
  assert.ok(await account(e, "9"));
  assert.equal((await send(path, "athlete")).status, 200);
  assert.equal(await account(e, "9"), null);
  assert.equal((await send(path, "athlete")).status, 200);
});
