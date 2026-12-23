import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";
import { deliverAlert, queueActivity, retryAlerts } from "../src/alerts.ts";
import { digest, now, sql } from "../src/core.ts";
import { execute } from "../src/commands.ts";
import { env, grant, intercept, linked } from "./support.mjs";

const event = (overrides = {}) => ({
  object_type: "activity",
  aspect_type: "create",
  owner_id: 23,
  object_id: "9876543210987654321",
  event_time: now(),
  ...overrides,
});
const direct = () =>
  Response.json({ type: 1, id: "101", recipients: [{ id: "9" }] });
async function setup(t, send = () => Response.json({}), channel = direct) {
  const e = env();
  e.DISCORD_BOT_TOKEN = "local-test";
  const calls = intercept(t, (url, opts) => {
    if (url.endsWith("/token")) return grant();
    if (url.endsWith("/users/@me/channels")) return channel();
    if (url.endsWith("/messages")) return send(opts);
    return Response.json({});
  });
  await linked(e);
  const run = (cmd, id) => execute(e, "9", cmd, { id });
  return { e, calls, run };
}
test("new activity webhook schedules one owner DM with the exact ID and no Strava read", async (t) => {
  const { e, calls, run } = await setup(t);
  const url = e.PUBLIC_URL + "/hooks/" + (await digest(e.HOOK_KEY));
  const pending = [];
  async function post() {
    const req = new Request(url, {
      method: "POST",
      body: JSON.stringify(event()).replace(
        '"9876543210987654321"',
        "9876543210987654321",
      ),
    });
    return worker.fetch(req, e, { waitUntil: (p) => pending.push(p) });
  }
  assert.match((await run("status")).embeds[0].description, /alerts +Off/);
  await post();
  assert.equal(pending.length, 0);
  await run("alerts", "on");
  assert.match((await run("status")).embeds[0].description, /alerts +On/);
  assert.equal((await post()).status, 200);
  await post();
  await Promise.all(pending);
  assert.equal(pending.length, 1);
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[1].body).recipient_id, "9");
  assert.equal(
    calls[2].url,
    "https://discord.com/api/v10/channels/101/messages",
  );
  const data = JSON.parse(calls[2].body);
  assert.deepEqual(data.allowed_mentions, { parse: [] });
  assert.equal(
    data.components[0].components[0].url,
    "https://www.strava.com/activities/9876543210987654321",
  );
  assert.ok(data.enforce_nonce);
  assert.equal(
    data.components[0].components.find((b) => b.label === "Get link")
      ?.custom_id,
    "activity-link:9:9876543210987654321",
  );
  assert.equal(
    data.embeds[0].description.split("\n")[0],
    data.components[0].components[0].url,
  );
  assert.match(data.embeds[0].description, /address bar/);
  assert.match(data.embeds[0].description, /Copy Link/);
  assert.match(data.embeds[0].description, /Discord channel/);
  assert.equal((await sql(e, "SELECT box FROM alert_jobs").first()).box, null);
});
test("reject old events, updates, other athletes and events before consent", async (t) => {
  const { e, run, calls } = await setup(t);
  await run("alerts", "on");
  for (const change of [
    { aspect_type: "update" },
    { owner_id: 24 },
    { event_time: now() - 12 },
    { event_time: undefined },
    { event_time: now() - 86400 },
  ]) {
    assert.equal(await queueActivity(e, event(change)), undefined);
  }
  assert.equal(calls.length, 1);
});
test("an activity deletion or opt-out cancels outstanding alerts", async (t) => {
  const { e, calls, run } = await setup(t);
  await run("alerts", "on");
  const key = await queueActivity(e, event());
  const job = await sql(e, "SELECT * FROM alert_jobs").first();
  assert.doesNotMatch(JSON.stringify(job), /9876543210987654321/);
  await queueActivity(e, event({ aspect_type: "delete" }));
  await deliverAlert(e, key);
  const later = await queueActivity(e, event({ object_id: 33 }));
  await run("alerts", "off");
  await deliverAlert(e, later);
  assert.equal(calls.length, 1);
  assert.equal(await sql(e, "SELECT * FROM alert_jobs").first(), null);
});
test("revocation removes the preference and the queue", async (t) => {
  const { e, run } = await setup(t);
  await run("alerts", "on");
  await queueActivity(e, event());
  await execute(e, "9", "disconnect", { confirm: "true" });
  assert.equal(await sql(e, "SELECT * FROM alert_preferences").first(), null);
  assert.equal(await sql(e, "SELECT * FROM alert_jobs").first(), null);
});
test("a group channel can never receive an alert", async (t) => {
  const { e, calls, run } = await setup(t, undefined, () =>
    Response.json({ type: 3, id: "102", recipients: [{ id: "9" }] }),
  );
  await run("alerts", "on");
  await deliverAlert(e, await queueActivity(e, event()));
  assert.equal(calls.length, 2);
  assert.match((await run("status")).embeds[0].description, /Paused/);
});
test("Discord denial pauses future messages until the user opts in again", async (t) => {
  const { e, calls, run } = await setup(
    t,
    () => new Response(null, { status: 403 }),
  );
  await run("alerts", "on");
  await deliverAlert(e, await queueActivity(e, event()));
  assert.equal(await queueActivity(e, event({ object_id: 577 })), undefined);
  assert.match((await run("status")).embeds[0].description, /Paused/);
  await run("alerts", "on");
  assert.ok(await queueActivity(e, event({ object_id: 810 })));
  assert.equal(calls.length, 3);
});
test("a transient failure retries the same job once with the same nonce", async (t) => {
  let attempt = 0;
  const { e, calls, run } = await setup(t, () =>
    ++attempt === 1
      ? new Response(null, { status: 429, headers: { "retry-after": "120" } })
      : Response.json({}),
  );
  await run("alerts", "on");
  const key = await queueActivity(e, event());
  await Promise.all([deliverAlert(e, key), deliverAlert(e, key)]);
  await retryAlerts(e);
  assert.equal(attempt, 1);
  const job = await sql(e, "SELECT due FROM alert_jobs").first();
  t.mock.timers.enable({ apis: ["Date"], now: job.due * 1000 });
  await retryAlerts(e);
  await retryAlerts(e);
  assert.equal(attempt, 2);
  assert.equal(
    JSON.parse(calls[2].body).nonce,
    JSON.parse(calls[4].body).nonce,
  );
});
