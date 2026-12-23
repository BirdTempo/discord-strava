import { setAlerts, queueActivity, deliverAlert } from "../src/alerts.ts";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { env } from "../test/support.mjs";
import { cached } from "../src/cache.ts";
import { budget, rateHeaders } from "../src/quota.ts";
import { begin, authorize, account, callback } from "../src/account.ts";
import { clean } from "../src/core.ts";

const platform = new Miniflare(
  convertV4MiniflareOptions({
    cf: false,
    modules: true,
    script: "export default {fetch(){return new Response(null)}}",
    d1Databases: ["DB"],
    cache: true,
    compatibilityDate: JSON.parse(readFileSync("wrangler.jsonc", "utf8"))
      .compatibility_date,
  }),
);
try {
  const e = { ...env(), DB: await platform.getD1Database("DB") };
  globalThis.caches = await platform.getCaches();
  for (const file of readdirSync("migrations").sort()) {
    const statements = readFileSync("migrations/" + file, "utf8")
      .replace(/^--.*$/gm, "")
      .trim()
      .split(
        /;\s*(?=CREATE|ALTER|UPDATE accounts SET cache_version=hex\(randomblob\(16\)\);|$)/,
      )
      .filter(Boolean);
    for (const query of statements) await e.DB.prepare(query).run();
  }
  const { pin, url } = await begin(e, "9", "basic");
  const params = new URL(url).searchParams;
  params.set("pin", pin);
  const reply = await authorize(
    e,
    new Request(url, {
      method: "POST",
      headers: { Origin: e.PUBLIC_URL },
      body: params,
    }),
  );
  const state = new URL(reply.headers.get("location")).searchParams.get(
    "state",
  );
  const original = globalThis.fetch;
  globalThis.fetch = (url, ...opts) =>
    url === "https://www.strava.com/oauth/token"
      ? Promise.resolve(
          Response.json({
            access_token: "test",
            refresh_token: "test",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            athlete: { id: 23 },
          }),
        )
      : original(url, ...opts);
  await callback(
    e,
    new Request(
      e.PUBLIC_URL +
        "/oauth/callback?scope=read,activity:read&code=test&state=" +
        state,
      { headers: { cookie: reply.headers.get("set-cookie") } },
    ),
  );
  globalThis.fetch = original;
  const a = await account(e, "9");
  assert.ok(a.cache_version);
  let calls = 0;
  for (let i = 0; i < 2; i++) {
    const value = await cached(e, a, "/athlete", async () => {
      calls++;
      await budget(e, false);
      await rateHeaders(
        e,
        new Response("", { headers: { "X-ReadRateLimit-Usage": "100,110" } }),
      );
      return { id: 23 };
    });
    assert.equal(value.id, 23);
  }
  assert.equal(calls, 1);
  await assert.rejects(budget(e, false), /request limit/);
  await budget(e, true);
  e.DISCORD_BOT_TOKEN = "test";
  await setAlerts(e, "9", "on");
  const event = {
    object_id: 42,
    owner_id: 23,
    aspect_type: "create",
    event_time: Math.floor(Date.now() / 1000),
  };
  const key = await queueActivity(e, event);
  assert.ok(key);
  assert.equal(await queueActivity(e, event), undefined);
  let deliveries = 0;
  globalThis.fetch = (url, ...args) => {
    if (url === "https://discord.com/api/v10/users/@me/channels")
      return Promise.resolve(
        Response.json({ id: "102", type: 1, recipients: [{ id: "9" }] }),
      );
    if (url === "https://discord.com/api/v10/channels/102/messages") {
      deliveries++;
      return Promise.resolve(Response.json({}));
    }
    return original(url, ...args);
  };
  try {
    await deliverAlert(e, key);
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(deliveries, 1);
  assert.equal(
    (await e.DB.prepare("SELECT box FROM alert_jobs").first()).box,
    null,
  );
  await setAlerts(e, "9", "off");
  assert.equal(await e.DB.prepare("SELECT * FROM alert_jobs").first(), null);
  console.log(
    "Local D1 alert check passed. One mock DM for two identical events.",
  );
  await clean(e);
  console.log(
    "Local D1 and Cache API passed. Two reads used one load. The read cap preserved the upload budget.",
  );
} finally {
  await platform.dispose();
}
