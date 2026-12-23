import test from "node:test";
import assert from "node:assert/strict";
import { now, hex, utf } from "../src/core.ts";
import worker from "../src/index.ts";
import { command, commands } from "../src/catalog.ts";
import { env, intercept } from "./support.mjs";
import { execute } from "../src/commands.ts";

async function chat() {
  const e = env();
  const keys = await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ]);
  e.DISCORD_PUBLIC_KEY = hex(
    new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)),
  );
  return async (data, age = 0, tamper = false) => {
    const body = JSON.stringify({
      id: "1234",
      application_id: "100",
      token: "interaction",
      member: { user: { id: "7" } },
      guild_id: "8",
      ...data,
    });
    const ts = String(now() - age);
    const signature = hex(
      new Uint8Array(
        await crypto.subtle.sign(
          "Ed25519",
          keys.privateKey,
          utf.encode(ts + body),
        ),
      ),
    );
    let pending;
    const response = await worker.fetch(
      new Request(e.PUBLIC_URL + "/discord", {
        method: "POST",
        body: tamper ? body + " " : body,
        headers: {
          "x-signature-ed25519": signature,
          "x-signature-timestamp": ts,
        },
      }),
      e,
      {
        waitUntil(task) {
          pending = task;
        },
      },
    );
    await pending;
    return response;
  };
}
test("signed PING succeeds, altered, foreign and stale requests fail", async () => {
  const send = await chat();
  assert.deepEqual(await (await send({ type: 1 })).json(), { type: 1 });
  assert.equal((await send({ type: 1 }, 0, true)).status, 401);
  assert.equal((await send({ type: 1 }, 301)).status, 401);
  assert.equal((await send({ type: 1, application_id: "200" })).status, 401);
});
test("commands defer privately, suppress mentions and reject duplicate work", async (t) => {
  const calls = intercept(t, () => Response.json({}));
  const send = await chat();
  const cmd = {
    type: 2,
    data: { name: "pace", options: [{ name: "connect" }] },
  };
  assert.deepEqual(await (await send(cmd)).json(), {
    type: 5,
    data: { flags: 64 },
  });
  await send(cmd);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "PATCH");
  assert.deepEqual(JSON.parse(calls[0].body).allowed_mentions, { parse: [] });
  assert.match(calls[0].body, /Continue/);
});
test("meetup RSVP is idempotent, only the host can cancel", async () => {
  const e = env();
  const args = {
    title: "@everyone",
    place: "Park",
    id: "333",
    start: new Date((now() + 86400) * 1000)
      .toISOString()
      .replace(/\.\d+Z/, "Z"),
  };
  const payload = await execute(e, "7", "meetup", args);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.match(payload.embeds[0].description, /1 confirmed/);
  for (let i = 0; i < 2; i++)
    assert.match(
      (await execute(e, "8", "join", args)).embeds[0].description,
      /2 confirmed/,
    );
  await assert.rejects(execute(e, "8", "cancel", args), /host/);
  await execute(e, "7", "cancel", args);
  await assert.rejects(execute(e, "8", "join", args), /closed/);
});
test("command guide covers the Discord schema and the preview refuses installation", async () => {
  const e = env();
  const get = (path) => worker.fetch(new Request(e.PUBLIC_URL + path), e, {});
  assert.equal((await get("/install")).status, 302);
  e.STRAVA_CLIENT_SECRET = "";
  assert.equal((await get("/install")).status, 503);
  const html = await (await get("/")).text();
  assert.ok(command.options.length <= 25);
  assert.equal(commands.length, new Set(commands.map((c) => c.name)).size);
  assert.equal((html.match(/<details>/g) ?? []).length, commands.length);
  for (const c of commands) {
    assert.ok(html.includes("/pace " + c.name));
    assert.ok(c.description.length <= 100);
    let optional = false;
    for (const o of c.options) {
      assert.ok(!optional || !o.required);
      if (!o.required) optional = true;
      assert.ok((o.choices ?? []).length <= 25);
    }
  }
});
test("personal installs use a distinct link and cannot publish meetup details", async (t) => {
  const e = env();
  for (const [path, kind] of [
    ["personal", "1"],
    ["install", "0"],
  ]) {
    const r = await worker.fetch(new Request(e.PUBLIC_URL + "/" + path), e, {});
    const url = new URL(r.headers.get("location"));
    assert.equal(url.searchParams.get("integration_type"), kind);
    assert.equal(url.searchParams.get("scope"), "applications.commands");
  }
  const send = await chat();
  const calls = intercept(t, () => Response.json({}));
  const data = {
    type: 2,
    data: {
      name: "pace",
      options: [
        {
          name: "meetup",
          options: [
            {
              name: "start",
              value: new Date((now() + 86400) * 1000)
                .toISOString()
                .replace(/\.\d+Z/, "Z"),
            },
            { name: "title", value: "Trail" },
            { name: "place", value: "Park" },
          ],
        },
      ],
    },
  };
  const r = await send({ ...data, authorizing_integration_owners: { 1: "7" } });
  assert.equal((await r.json()).data.flags, 64);
  assert.equal(calls.length, 0);
  const published = await send({
    ...data,
    authorizing_integration_owners: { 0: "8" },
  });
  assert.equal((await published.json()).data.flags, 0);
  assert.match(calls[0].body, /Trail/);
});
