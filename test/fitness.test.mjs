import test from "node:test";
import assert from "node:assert/strict";
import { execute } from "../src/commands.ts";
import { format, plot, start } from "../src/cards.ts";
import { env, intercept, grant, linked } from "./support.mjs";
import { account } from "../src/account.ts";
import { fitness } from "../src/fitness.ts";
import { reserve, sql } from "../src/core.ts";

const row = {
  id: 42,
  athlete: { id: 23 },
  sport_type: "Run",
  name: "River",
  distance: 5000,
  moving_time: 1500,
  elapsed_time: 1510,
  average_speed: 10 / 3,
  total_elevation_gain: 32,
  start_date: "2026-01-01T00:00:00Z",
};
const responses = {
  "/athlete": {
    id: 23,
    firstname: "Elle",
    shoes: [{ name: "Road", id: "g12", distance: 5000 }],
  },
  "/gear/g12": { name: "Road", distance: 5000 },
  "/athletes/23/stats": {
    ytd_run_totals: {
      count: 10,
      distance: 50000,
      elevation_gain: 300,
      moving_time: 15000,
    },
  },
  "/athlete/activities?page=1&per_page=5&before=1767225600": [row],
  "/activities/42": { ...row, splits_metric: [{ ...row, distance: 1000 }] },
  "/activities/42/laps": [row],
  "/activities/42/zones": [
    {
      type: "heartrate",
      distribution_buckets: [{ min: 90, max: 100, time: 120 }],
    },
  ],
  "/activities/42/streams?keys=altitude&key_by_type=true": {
    altitude: { data: [10, 30, 20] },
  },
  "/athlete/clubs?page=1&per_page=5": [{ id: 42, name: "Club" }],
  "/athletes/23/routes?page=1&per_page=5": [{ ...row, elevation_gain: 300 }],
  "/routes/42": { ...row, elevation_gain: 300, estimated_moving_time: 1500 },
  "/segments/starred?page=1&per_page=5": [{ ...row, average_grade: 6 }],
  "/segments/42": { ...row, average_grade: 6, total_elevation_gap: 300 },
  "/segment_efforts?per_page=50&segment_id=42": [row],
};
for (const [cmd, o, expected] of [
  ["profile", {}, "Elle"],
  ["gear", { id: "g12" }, "Road"],
  ["stats", {}, "50.00 km"],
  ["recent", { before: "2026-01-01" }, "River"],
  ["activity", { id: "42" }, "05:00 /km"],
  ["laps", { id: "42" }, "25:00"],
  ["splits", { id: "42" }, "1.00 km"],
  ["zones", { id: "42" }, "02:00"],
  ["stream", { id: "42", sensor: "altitude" }, "▁█▅"],
  ["clubs", {}, "Club"],
  ["routes", {}, "300 m"],
  ["route", { id: "42" }, "25:00"],
  ["segments", {}, "6%"],
  ["segment", { id: "42" }, "300 m"],
  ["efforts", { id: "42" }, "25:00"],
]) {
  test("private view /pace " + cmd, async (t) => {
    const e = env();
    const calls = intercept(t, (url) =>
      url.endsWith("/token")
        ? grant()
        : Response.json(responses[url.slice(e.FITNESS_API.length)]),
    );
    await linked(e);
    const payload = await execute(e, "9", cmd, o);
    assert.ok(
      JSON.stringify(payload).includes(expected),
      JSON.stringify(payload),
    );
    assert.ok(
      calls
        .slice(1)
        .every((c) => c.headers.Authorization === "Bearer access-value"),
    );
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.ok(payload.components[0].components.length <= 5);
  });
}
test("route IDs survive 64-bit JSON and pages keep the date cursor", async (t) => {
  const e = env();
  intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.includes("/routes")
        ? new Response('[{"id":9876543210987654321,"name":"Rock"}]')
        : Response.json([row, row, row, row, row]),
  );
  await linked(e);
  assert.match(
    JSON.stringify(await execute(e, "9", "routes", {})),
    /route:9876543210987654321/,
  );
  assert.match(
    JSON.stringify(await execute(e, "9", "recent", { before: "2026-02-01" })),
    /recent::2:2026-02-01/,
  );
});
test("an activity ID cannot expose a different athlete", async (t) => {
  const e = env();
  intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : Response.json({ ...row, athlete: { id: 12 } }),
  );
  await linked(e);
  await assert.rejects(execute(e, "9", "activity", { id: "42" }), /your own/);
});
test("unit preferences persist and write permission defaults to off", async (t) => {
  const e = env(),
    calls = intercept(t, () => grant());
  await linked(e);
  await execute(e, "9", "units", { system: "imperial" });
  assert.equal((await account(e, "9")).units, "imperial");
  await assert.rejects(execute(e, "9", "log", { confirm: "true" }), /connect/);
  await assert.rejects(
    execute(e, "9", "disconnect", { confirm: "false" }),
    /No change/,
  );
  assert.equal(calls.length, 1);
});
test("log, edit and star use explicit writes and restrict visibility", async (t) => {
  const e = env(),
    calls = intercept(t, (url) =>
      url.endsWith("/token") ? grant() : Response.json(row),
    );
  await linked(e, "edit");
  await execute(e, "9", "log", {
    name: "Track",
    sport: "Run",
    minutes: "10",
    start: "2026-01-01T12:30+08:00",
    distance: "2",
    confirm: "true",
  });
  assert.deepEqual(Object.fromEntries(calls.at(-1).body), {
    name: "Track",
    sport_type: "Run",
    start_date_local: "2026-01-01T12:30+08:00",
    elapsed_time: "600",
    distance: "2000",
    visibility: "only_me",
  });
  await execute(e, "9", "edit", {
    id: "42",
    visibility: "only_me",
    confirm: "true",
  });
  assert.equal(calls.at(-1).method, "PUT");
  assert.deepEqual(JSON.parse(calls.at(-1).body), { visibility: "only_me" });
  await execute(e, "9", "star", { id: "42", action: "add", confirm: "true" });
  assert.match(calls.at(-1).url, /segments\/42\/starred$/);
  assert.equal(calls.at(-1).body.get("starred"), "true");
});
test("upload limits the source, keeps only the file in memory and checks completion", async (t) => {
  const e = env();
  const calls = intercept(t, (url, opts) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith("https://cdn.discordapp.com/")
        ? new Response("abc")
        : Response.json(
            opts.method === "POST" ? { id: 31 } : { id: 31, activity_id: 42 },
          ),
  );
  await linked(e, "edit");
  const file = {
    confirm: "true",
    filename: "test.fit",
    size: "3",
    url: "https://example.test/attachments/test.fit",
  };
  await assert.rejects(execute(e, "9", "upload", file), /Discord attachment/);
  await execute(e, "9", "upload", {
    ...file,
    url: "https://cdn.discordapp.com/attachments/test.fit",
  });
  assert.equal(calls.at(-1).body.get("visibility"), "only_me");
  assert.equal(calls.at(-1).body.get("file").size, 3);
  assert.match(
    JSON.stringify(await execute(e, "9", "upload-status", { id: "31" })),
    /activities\/42/,
  );
});
test("429 pauses later calls and does not leak an error body", async (t) => {
  const e = env(),
    calls = intercept(t, (url) =>
      url.endsWith("/token")
        ? grant()
        : new Response("secret", {
            status: 429,
            headers: { "Retry-After": "42" },
          }),
    );
  const get = fitness(e, await linked(e));
  for (let i = 0; i < 2; i++)
    await assert.rejects(get("/athlete"), /request limit/);
  assert.equal(calls.length, 2);
});
test("an exhausted read budget does not block a manual activity", async (t) => {
  const e = env(),
    calls = intercept(t, (url) =>
      url.endsWith("/token") ? grant() : Response.json(row),
    );
  const get = fitness(e, await linked(e, "edit"));
  for (let i = 0; i < 100; i++) await reserve(e, "read15", 900, 100);
  await assert.rejects(get("/athlete"), /request limit/);
  await get("/activities", "POST", new URLSearchParams({ name: "Run" }));
  assert.equal(calls.length, 2);
  assert.equal(
    await sql(e, "SELECT hits FROM quotas WHERE bucket='all15'").first("hits"),
    1,
  );
});
test("retry a transient read once and never repeat a write", async (t) => {
  const e = env();
  let attempt = 0;
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : ++attempt === 2
        ? Response.json(row)
        : new Response(null, { status: 503 }),
  );
  const get = fitness(e, await linked(e, "edit"));
  assert.equal((await get("/activities/42")).id, 42);
  await assert.rejects(
    get("/activities", "POST", new URLSearchParams({ name: "Run" })),
    /Check Strava/,
  );
  assert.equal(calls.length, 4);
});
test("units, flat traces and invalid dates", () => {
  assert.equal(format(true).distance(1609.344), "1.00 mi");
  assert.equal(format(false).pace(2, "Swim"), "00:50 /100 m");
  assert.equal(plot([42, 42]), "▁▁");
  assert.throws(() => start("2026-02-31T00:00Z"));
  assert.throws(() => start("2026-12-12T20:00"));
});

test("activity, splits, embedded laps and repeat clicks use one API call", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : Response.json({ ...row, laps: [row], splits_metric: [row] }),
  );
  await linked(e);
  for (const cmd of ["activity", "splits", "laps", "activity"])
    await execute(e, "9", cmd, { id: "42" });
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
  assert.equal(
    await sql(e, "SELECT hits FROM quotas WHERE bucket='read15'").first("hits"),
    1,
  );
});
test("concurrent clicks share one read and edits invalidate cached details", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token") ? grant() : Response.json(row),
  );
  const a = await linked(e, "edit");
  const get = fitness(e, a);
  await Promise.all([get("/activities/42"), get("/activities/42")]);
  assert.equal(calls.length, 2);
  await execute(e, "9", "edit", { id: "42", name: "Hills", confirm: "true" });
  assert.equal(calls.at(-1).method, "PUT");
  await execute(e, "9", "activity", { id: "42" });
  assert.equal(calls.length, 4);
});
test("webhook changes and relinks invalidate the prior cache without API calls", async (t) => {
  const { hook } = await import("../src/account.ts");
  const { digest } = await import("../src/core.ts");
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token") ? grant() : Response.json(row),
  );
  await linked(e);
  const read = () => execute(e, "9", "activity", { id: "42" });
  await read();
  const url = new URL(e.PUBLIC_URL + "/hooks/" + (await digest(e.HOOK_KEY)));
  await hook(
    e,
    url,
    new Request(url, {
      method: "POST",
      body: JSON.stringify({
        owner_id: 23,
        aspect_type: "delete",
        object_type: "activity",
        object_id: 42,
      }),
    }),
  );
  assert.equal(calls.length, 2);
  await read();
  await linked(e);
  await read();
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 3);
});
test("remote usage reduces the shared read budget but leaves the upload budget available", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : Response.json(row, {
          headers: {
            "X-ReadRateLimit-Usage": "99,999",
            "X-ReadRateLimit-Limit": "100,1000",
          },
        }),
  );
  const get = fitness(e, await linked(e, "edit"));
  await get("/activities/42");
  await get("/activities/43");
  await assert.rejects(get("/activities/44"), /request limit/);
  await get("/activities/42");
  await get("/activities", "POST", new URLSearchParams({ name: "Run" }));
  assert.equal(calls.length, 4);
});
test("all four shared windows stop at the last slot under concurrent requests", async () => {
  const { budget, rateHeaders } = await import("../src/quota.ts");
  for (const [header, usage, create] of [
    ["X-RateLimit-Usage", "199,300", true],
    ["X-RateLimit-Usage", "30,1999", true],
    ["X-ReadRateLimit-Usage", "99,100", false],
    ["X-ReadRateLimit-Usage", "10,999", false],
  ]) {
    const e = env();
    await rateHeaders(e, new Response(null, { headers: { [header]: usage } }));
    const requests = await Promise.allSettled([
      budget(e, create),
      budget(e, create),
    ]);
    assert.equal(requests.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(
      requests.find((r) => r.status === "rejected").reason.message,
      /request limit/,
    );
  }
});
