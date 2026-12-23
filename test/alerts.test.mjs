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

async function autoSetup(t, { record = {}, member, send } = {}) {
  const e = env();
  e.DISCORD_BOT_TOKEN = "test";
  const calls = intercept(t, (url, options) => {
    if (url.endsWith("/token")) return grant();
    if (url.startsWith(e.FITNESS_API))
      return Response.json({
        id: url.split("/").at(-1),
        athlete: { id: 23 },
        visibility: "everyone",
        start_date: new Date().toISOString(),
        name: "Do not post",
        distance: 123,
        ...record,
      });
    if (url.endsWith("/guilds/8/members/9"))
      return member ? member(e) : Response.json({ user: { id: "9" } });
    if (url.endsWith("/channels/112/messages"))
      return send ? send(options) : Response.json({});
    if (url.endsWith("/users/@me/channels")) return direct();
    if (url.endsWith("/channels/101/messages")) return Response.json({});
    return new Response(null, { status: 404 });
  });
  await linked(e);
  await sql(
    e,
    "INSERT INTO channel_preferences(uid,guild,channel,since) VALUES ('9','8','112',?)",
    now() - 1,
  ).run();
  return {
    e,
    calls,
    posts: () => calls.filter((c) => c.url.endsWith("/channels/112/messages")),
  };
}

test("a duplicate webhook produces one channel URL, one read and an independent private alert", async (t) => {
  const { e, calls, posts } = await autoSetup(t);
  await execute(e, "9", "alerts", { id: "on" });
  const url = e.PUBLIC_URL + "/hooks/" + (await digest(e.HOOK_KEY));
  const tasks = [];
  for (let n = 0; n < 2; n++) {
    const response = await worker.fetch(
      new Request(url, { method: "POST", body: JSON.stringify(event()) }),
      e,
      { waitUntil: (task) => tasks.push(task) },
    );
    assert.equal(response.status, 200);
  }
  await Promise.all(tasks);
  assert.equal(tasks.length, 1);
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
  assert.equal(posts().length, 1);
  const { nonce, ...message } = JSON.parse(posts()[0].body);
  assert.deepEqual(message, {
    content: "https://www.strava.com/activities/9876543210987654321",
    allowed_mentions: { parse: [] },
    enforce_nonce: true,
  });
  const dm = calls.find((c) => c.url.endsWith("/channels/101/messages"));
  assert.notEqual(nonce, JSON.parse(dm.body).nonce);
  assert.equal(
    (await sql(e, "SELECT box FROM channel_jobs").first()).box,
    null,
  );
});

for (const [label, record] of Object.entries({
  private: { visibility: "only_me" },
  followers: { visibility: "followers_only" },
  unknown: { visibility: undefined },
  inconsistent: { private: true },
  prior: { start_date: "2020-01-01T00:00:00Z" },
  foreign: { athlete: { id: 11 } },
  mismatch: { id: "999" },
})) {
  test("automatic posts skip " + label + " activities", async (t) => {
    const { e, calls, posts } = await autoSetup(t, { record });
    await deliverAlert(e, await queueActivity(e, event()));
    assert.equal(posts().length, 0);
    assert.equal(calls.length, 2);
    assert.equal(
      (await sql(e, "SELECT box FROM channel_jobs").first()).box,
      null,
    );
  });
}

test("channel opt-out during delivery blocks the post", async (t) => {
  const { e, posts } = await autoSetup(t, {
    member: async (e) => {
      await sql(e, "DELETE FROM channel_preferences WHERE uid='9'").run();
      return Response.json({ user: { id: "9" } });
    },
  });
  await deliverAlert(e, await queueActivity(e, event()));
  assert.equal(posts().length, 0);
  assert.equal(await sql(e, "SELECT * FROM channel_jobs").first(), null);
});

test("departure from a server pauses automatic posts but preserves private alerts", async (t) => {
  const { e, calls, posts } = await autoSetup(t, {
    member: () => new Response(null, { status: 404 }),
  });
  await execute(e, "9", "alerts", { id: "on" });
  await deliverAlert(e, await queueActivity(e, event()));
  assert.equal(posts().length, 0);
  assert.equal(
    (await sql(e, "SELECT blocked FROM channel_preferences").first()).blocked,
    1,
  );
  assert.equal(
    (await sql(e, "SELECT blocked FROM alert_preferences").first()).blocked,
    0,
  );
  assert.equal(
    calls.filter((c) => c.url.endsWith("/channels/101/messages")).length,
    1,
  );
});

test("automatic posts respect consent time, activity deletion and account removal", async (t) => {
  const { e, calls } = await autoSetup(t);
  assert.equal(
    await queueActivity(e, event({ event_time: now() - 10 })),
    undefined,
  );
  assert.equal(
    await queueActivity(e, event({ aspect_type: "update" })),
    undefined,
  );
  const first = await queueActivity(e, event());
  await queueActivity(e, event({ aspect_type: "delete" }));
  await deliverAlert(e, first);
  assert.equal(calls.length, 1);
  const next = await queueActivity(e, event({ object_id: 27 }));
  await execute(e, "9", "disconnect", { confirm: "true" });
  await deliverAlert(e, next);
  assert.equal(await sql(e, "SELECT * FROM channel_preferences").first(), null);
  assert.equal(await sql(e, "SELECT * FROM channel_jobs").first(), null);
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 0);
});

test("channel retries reuse the nonce and do not repeat a successful DM", async (t) => {
  let count = 0;
  const { e, posts, calls } = await autoSetup(t, {
    send: () =>
      ++count === 1 ? new Response(null, { status: 429 }) : Response.json({}),
  });
  await execute(e, "9", "alerts", { id: "on" });
  const key = await queueActivity(e, event());
  await Promise.all([deliverAlert(e, key), deliverAlert(e, key)]);
  assert.equal(posts().length, 1);
  await sql(e, "UPDATE channel_jobs SET due=0").run();
  await retryAlerts(e);
  assert.equal(posts().length, 2);
  assert.equal(posts()[0].body, posts()[1].body);
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
  assert.equal(
    calls.filter((c) => c.url.endsWith("/channels/101/messages")).length,
    1,
  );
});
