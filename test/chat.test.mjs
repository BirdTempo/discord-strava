import test from "node:test";
import assert from "node:assert/strict";
import { now, hex, utf } from "../src/core.ts";
import worker from "../src/index.ts";
import { command, commands } from "../src/catalog.ts";
import { env, intercept, grant, linked } from "./support.mjs";
import { execute } from "../src/commands.ts";

async function chat(e = env()) {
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
    assert.equal(
      url.searchParams.get("scope"),
      kind === "1" ? "applications.commands" : "applications.commands bot",
    );
    assert.equal(
      url.searchParams.get("permissions"),
      kind === "1" ? null : "19456",
    );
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

const activity = {
  id: 314,
  athlete: { id: 23 },
  name: "Track",
  distance: 1000,
  moving_time: 345,
  start_date: "2026-12-13T10:00:00Z",
};
const mapped = {
  ...activity,
  map: { summary_polyline: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
};
const recent = {
  type: 2,
  member: { user: { id: "9" } },
  data: { name: "pace", options: [{ name: "recent" }] },
};

test("recent sends one private route PNG for item 1 and no extra Strava requests", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([mapped, { ...activity, id: 316, name: "Bike" }])
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  const reply = await send(recent);
  assert.deepEqual(await reply.json(), { type: 5, data: { flags: 64 } });
  const body = calls.at(-1).body;
  assert.ok(body instanceof FormData);
  const json = JSON.parse(body.get("payload_json"));
  assert.equal(json.embeds[0].image.url, "attachment://route.png");
  assert.match(json.embeds[0].description, /Track/);
  assert.match(json.embeds[1].description, /Bike/);
  assert.equal(
    json.components[1].components[0].url,
    "https://www.strava.com/activities/314",
  );
  assert.ok(!JSON.stringify(json).includes(mapped.map.summary_polyline));
  const file = body.get("files[0]");
  assert.equal(file.type, "image/png");
  assert.equal(file.name, json.attachments[0].filename);
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16), 720);
  assert.equal(bytes.readUInt32BE(20), 400);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
});

test("recent never substitutes an older map if the first route is absent", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([activity, { ...mapped, id: 315 }])
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  await send(recent);
  assert.equal(JSON.parse(calls.at(-1).body).embeds[0].image, undefined);
  assert.equal(calls.length, 3);
});

test("Discord can reject the file without loss of the activity list", async (t) => {
  const e = env();
  const calls = intercept(t, (url, o) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([mapped])
        : o.body instanceof FormData
          ? new Response(null, { status: 413 })
          : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  await send(recent);
  assert.equal(calls.length, 4);
  assert.equal(calls.at(-1).method, "PATCH");
  assert.match(JSON.parse(calls.at(-1).body).embeds[0].description, /Track/);
  assert.doesNotMatch(calls.at(-1).body, /route.png|summary_polyline/);
});

test("status opens recent activities and Get link returns the selected URL privately without a Strava call", async (t) => {
  const e = env();
  const selected = "9876543210987654321";
  const other = { ...activity, id: selected, name: "Second" };
  const calls = intercept(t, (url) => {
    if (url.endsWith("/token")) return grant();
    if (url.includes("/athlete/activities?"))
      return Response.json([mapped, other]);
    if (url.endsWith("/activities/" + selected)) return Response.json(other);
    return Response.json({});
  });
  await linked(e);
  const send = await chat(e);
  let serial = 300;
  const click = async (button, uid = "9") =>
    send({
      type: 3,
      id: String(++serial),
      member: { user: { id: uid } },
      data: { custom_id: button.custom_id },
    });
  function findButton(message, label) {
    const buttons = message.components.flatMap((row) => {
      assert.ok(row.components.length <= 5);
      return row.components;
    });
    const target = buttons.find((b) => b.label === label);
    assert.ok(target, label);
    return target;
  }
  const status = await execute(e, "9", "status", {});
  assert.equal(calls.length, 1);
  await click(findButton(status, "Recent activities"));
  const list = JSON.parse(calls.at(-1).body.get("payload_json"));
  const first = await click(findButton(list, "Get link for #1"));
  assert.equal(
    (await first.json()).data.content,
    "https://www.strava.com/activities/314",
  );
  await click(findButton(list, "Open 2"));
  const detail = JSON.parse(calls.at(-1).body);
  const button = findButton(detail, "Get link");
  const before = calls.length;
  const response = await (await click(button)).json();
  assert.deepEqual(response, {
    type: 4,
    data: {
      content: "https://www.strava.com/activities/" + selected,
      flags: 68,
      allowed_mentions: { parse: [] },
    },
  });
  assert.equal(response.data.content, findButton(detail, "View on Strava").url);
  assert.equal((await click(button, "8")).status, 401);
  assert.equal(calls.length, before);
});

const server = {
  channel_id: "112",
  authorizing_integration_owners: { 0: "8" },
  member: { user: { id: "9" }, permissions: "2048" },
};
const channelButton = (payload, label = "Post link here") =>
  payload.components
    .flatMap((r) => r.components)
    .find((c) => c.label === label);

test("an activity ID entered in Discord can be posted only by its author in the original channel", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json(activity)
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  const cmd = {
    ...server,
    type: 2,
    data: {
      name: "pace",
      options: [
        {
          name: "activity",
          options: [
            { name: "id", value: "314" },
            { name: "private", value: true },
          ],
        },
      ],
    },
  };
  assert.equal((await (await send(cmd)).json()).data.flags, 64);
  const button = channelButton(
    JSON.parse(calls.at(-1).body),
    "Share to channel",
  );
  assert.ok(button);
  const action = {
    ...server,
    id: "45678",
    type: 3,
    data: { custom_id: button.custom_id },
  };
  for (const changes of [
    { channel_id: "101" },
    { member: { user: { id: "8" }, permissions: "2048" } },
    { guild_id: undefined },
    { member: { user: { id: "9" }, permissions: "0" } },
  ]) {
    const denied = await send({ ...action, ...changes });
    assert.ok(denied.status === 401 || (await denied.json()).data.flags === 64);
  }
  assert.deepEqual(await (await send(action)).json(), {
    type: 4,
    data: {
      content: "https://www.strava.com/activities/314",
      allowed_mentions: { parse: [] },
    },
  });
  assert.equal((await (await send(action)).json()).data.flags, 64);
  assert.equal(calls.length, 3);
});

test("status accepts an optional manual URL and strips extra parameters", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([activity])
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  await send({
    ...server,
    type: 2,
    data: { name: "pace", options: [{ name: "status" }] },
  });
  const status = JSON.parse(calls.at(-1).body);
  assert.ok(channelButton(status));
  const button = channelButton(status);
  const modal = await (
    await send({
      ...server,
      id: "81",
      type: 3,
      data: { custom_id: button.custom_id },
    })
  ).json();
  assert.equal(modal.type, 9);
  assert.doesNotMatch(JSON.stringify(modal), /314|Track/);
  const submit = (id, value) =>
    send({
      ...server,
      id,
      type: 5,
      data: {
        custom_id: modal.data.custom_id,
        components: [
          { type: 18, component: { type: 4, custom_id: "activity", value } },
        ],
      },
    });
  assert.equal(
    (await (await submit("82", "https://example.com/activities/123")).json())
      .data.flags,
    64,
  );
  const result = await (
    await submit(
      "83",
      "https://www.strava.com/activities/9876543210987654321?utm_source=foo",
    )
  ).json();
  assert.deepEqual(result.data, {
    content: "https://www.strava.com/activities/9876543210987654321",
    allowed_mentions: { parse: [] },
  });
  assert.equal(calls.length, 2);
});

test("personal installs respect external app permissions and never post from a DM", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token") ? grant() : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  const cmd = {
    type: 2,
    data: { name: "pace", options: [{ name: "status" }] },
  };
  await send({
    ...cmd,
    guild_id: undefined,
    member: undefined,
    user: { id: "9" },
    channel_id: "100",
  });
  assert.equal(channelButton(JSON.parse(calls.at(-1).body)), undefined);
  const external = { ...server, authorizing_integration_owners: { 1: "9" } };
  await send({ ...cmd, ...external, id: "161" });
  const button = channelButton(JSON.parse(calls.at(-1).body));
  const action = {
    ...external,
    type: 3,
    data: { custom_id: button.custom_id },
    id: "162",
  };
  assert.equal((await (await send(action)).json()).data.flags, 64);
  const permissions = String((1n << 50n) | (1n << 11n));
  assert.equal(
    (
      await (
        await send({
          ...action,
          id: "163",
          member: { user: { id: "9" }, permissions },
        })
      ).json()
    ).type,
    9,
  );
});

test("one click shares the selected URL with native previews and no extra read", async (t) => {
  const e = env();
  const second = { ...activity, id: "9876543210987654321", name: "Second" };
  const calls = intercept(t, (url) => {
    if (url.endsWith("/token")) return grant();
    if (url.includes("/athlete/activities?"))
      return Response.json([mapped, second]);
    if (url.endsWith("/activities/" + second.id)) return Response.json(second);
    return Response.json({});
  });
  await linked(e);
  const send = await chat(e);
  let serial = 460;
  const click = async (message, label) => {
    for (const row of message.components) assert.ok(row.components.length <= 5);
    return (
      await send({
        ...server,
        id: String(++serial),
        type: 3,
        data: { custom_id: channelButton(message, label).custom_id },
      })
    ).json();
  };
  await send({
    ...server,
    type: 2,
    data: { name: "pace", options: [{ name: "status" }] },
  });
  const status = JSON.parse(calls.at(-1).body);
  assert.equal((await click(status, "Recent activities")).data.flags, 64);
  const list = JSON.parse(calls.at(-1).body.get("payload_json"));
  assert.match(list.content, /preview/);
  assert.deepEqual(await click(list, "Share #1 to channel"), {
    type: 4,
    data: {
      content: "https://www.strava.com/activities/314",
      allowed_mentions: { parse: [] },
    },
  });
  assert.equal((await click(list, "Open 2")).data.flags, 64);
  const detail = JSON.parse(calls.at(-1).body);
  assert.match(detail.content, /<#112>/);
  assert.deepEqual(await click(detail, "Share to channel"), {
    type: 4,
    data: {
      content: "https://www.strava.com/activities/" + second.id,
      allowed_mentions: { parse: [] },
    },
  });
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 2);
});

test("only the athlete can opt in to a verified server text channel and stop from a DM", async (t) => {
  const e = env();
  e.DISCORD_BOT_TOKEN = "test";
  const calls = intercept(t, (url) => {
    if (url.endsWith("/token")) return grant();
    if (url.endsWith("/channels/112"))
      return Response.json({ id: "112", type: 0, guild_id: "8" });
    return Response.json({});
  });
  await linked(e);
  const send = await chat(e);
  const context = { ...server, app_permissions: "19456", channel: { type: 0 } };
  let serial = 100;
  const issue = async (custom, overrides = {}) => {
    const reply = await send({
      ...context,
      id: String(++serial),
      type: custom ? 3 : 2,
      data: custom
        ? { custom_id: custom }
        : { name: "pace", options: [{ name: "status" }] },
      ...overrides,
    });
    assert.equal((await reply.json()).data.flags, 64);
    return JSON.parse(calls.at(-1).body);
  };
  const button = channelButton(
    await issue(),
    "Set up automatic posts",
  ).custom_id;
  const confirmation = await issue(button);
  assert.match(confirmation.embeds[0].description, /Everyone/);
  const enable = channelButton(
    confirmation,
    "Enable in this channel",
  ).custom_id;
  for (const bad of [
    { guild_id: undefined },
    { channel_id: "200" },
    { member: { user: { id: "2" }, permissions: "8" } },
    { member: { user: { id: "9" }, permissions: "0" } },
    { authorizing_integration_owners: { 1: "9" } },
    { app_permissions: "0" },
    { channel: { type: 11 } },
  ]) {
    await issue(enable, bad);
    assert.equal(
      await e.DB.prepare("SELECT * FROM channel_preferences").first(),
      null,
    );
  }
  assert.match((await issue(enable)).embeds[0].title, /posts on/);
  const dest = await e.DB.prepare("SELECT * FROM channel_preferences").first();
  assert.equal(dest.channel, "112");
  assert.equal(dest.uid, "9");
  const dm = {
    guild_id: undefined,
    channel_id: "100",
    member: undefined,
    user: { id: "9" },
  };
  const status = await issue(null, dm);
  assert.match(status.embeds[0].description, /<#112>/);
  assert.equal(channelButton(status, "Set up automatic posts"), undefined);
  await issue(channelButton(status, "Stop automatic posts").custom_id, dm);
  assert.equal(
    await e.DB.prepare("SELECT * FROM channel_preferences").first(),
    null,
  );
  assert.ok(
    !calls.some(
      (c) => c.url.endsWith("/messages") || c.url.startsWith(e.FITNESS_API),
    ),
  );
});

const inChannel = (name, options = {}, context = {}) => ({
  ...server,
  type: 2,
  data: {
    name: "pace",
    options: [
      {
        name,
        options: Object.entries(options).map(([name, value]) => ({
          name,
          value,
        })),
      },
    ],
  },
  ...context,
});

test("recent in a channel shares only the latest Everyone link and keeps the full list private", async (t) => {
  const e = env();
  const id = "9876543210987654321";
  const records = [
    { ...mapped, visibility: "followers_only" },
    { ...activity, id, visibility: "everyone" },
    { ...activity, id: 55, visibility: "everyone" },
  ];
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json(records)
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  assert.deepEqual(
    await (
      await send(inChannel("recent", { page: 2, before: "2026-12-01" }))
    ).json(),
    { type: 5, data: { flags: 0 } },
  );
  const post = JSON.parse(calls.at(-1).body);
  assert.equal(post.content, "https://www.strava.com/activities/" + id);
  assert.deepEqual(post.allowed_mentions, { parse: [] });
  assert.doesNotMatch(
    JSON.stringify(post),
    /314|Track|route.png|followers|\/55|summary_polyline/,
  );
  assert.ok(!post.embeds?.length && !post.flags);
  const action = {
    ...server,
    type: 3,
    id: "448",
    data: { custom_id: channelButton(post, "Open privately").custom_id },
  };
  const other = await send({
    ...action,
    id: "447",
    member: { user: { id: "8" }, permissions: "2048" },
  });
  assert.ok(other.status === 401 || (await other.json()).data.flags === 64);
  assert.equal((await (await send(action)).json()).data.flags, 64);
  assert.ok(calls.at(-1).body instanceof FormData);
  assert.match(calls.at(-1).body.get("payload_json"), /Track/);
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
});

test("channel replies never publish restricted or unverified results, owner IDs or account errors", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([
            { ...activity, visibility: "only_me" },
            { ...activity, id: 555, visibility: "followers_only" },
            { ...activity, id: 666, visibility: "everyone", private: true },
            { ...activity, id: 777 },
          ])
        : Response.json({}),
  );
  const send = await chat(e);
  for (const id of ["901", "902"]) {
    if (id === "902") await linked(e);
    assert.equal(
      (await (await send(inChannel("recent", {}, { id }))).json()).data.flags,
      0,
    );
    const output = calls.at(-1).body;
    assert.doesNotMatch(
      output,
      /Track|314|555|666|777|connect|access|athlete|\/activities\//i,
    );
  }
});

test("personal views remain private in DMs, on request, and when Discord blocks public replies", async (t) => {
  const e = env();
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json([{ ...activity, visibility: "everyone" }])
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  let serial = 750;
  for (const cmd of [
    inChannel("recent", { private: true }),
    inChannel(
      "recent",
      {},
      { guild_id: undefined, member: undefined, user: { id: "9" } },
    ),
    inChannel("recent", {}, { authorizing_integration_owners: { 1: "9" } }),
    inChannel(
      "recent",
      {},
      { member: { user: { id: "9" }, permissions: "0" } },
    ),
  ]) {
    assert.equal(
      (await (await send({ ...cmd, id: String(++serial) })).json()).data.flags,
      64,
    );
    assert.match(calls.at(-1).body, /Track/);
  }
  assert.match(calls.at(-1).body, /Send Messages/);
});

test("activity, laps and splits share only an owned public link and reuse the same read", async (t) => {
  const e = env();
  const item = {
    ...mapped,
    visibility: "everyone",
    average_heartrate: 126,
    gear: { name: "Private shoes" },
    laps: [],
    splits_metric: [],
  };
  const calls = intercept(t, (url) =>
    url.endsWith("/token")
      ? grant()
      : url.startsWith(e.FITNESS_API)
        ? Response.json(item)
        : Response.json({}),
  );
  await linked(e);
  const send = await chat(e);
  let serial = 810;
  const context = {
    authorizing_integration_owners: { 1: "9" },
    member: { user: { id: "9" }, permissions: String((1n << 50n) | 2048n) },
  };
  for (const name of ["activity", "laps", "splits"]) {
    const options = commands.find((c) => c.name === name).options;
    assert.ok(
      options.some((o) => o.name === "private" && o.type === 5 && !o.required),
    );
    const reply = await send(
      inChannel(name, { id: "314" }, { ...context, id: String(++serial) }),
    );
    assert.equal((await reply.json()).data.flags, 0);
    const message = JSON.parse(calls.at(-1).body);
    assert.equal(message.content, "https://www.strava.com/activities/314");
    assert.doesNotMatch(
      JSON.stringify(message),
      /shoes|heart|126|route.png|Track/,
    );
    const detail = await send({
      ...server,
      type: 3,
      id: String(++serial),
      data: { custom_id: channelButton(message, "Open privately").custom_id },
    });
    assert.equal((await detail.json()).data.flags, 64);
    assert.match(calls.at(-1).body, /Track/);
  }
  assert.equal(calls.filter((c) => c.url.startsWith(e.FITNESS_API)).length, 1);
  await send(
    inChannel("activity", { id: "856" }, { ...context, id: String(++serial) }),
  );
  assert.doesNotMatch(calls.at(-1).body, /activities\/|Track|856|314/);
});
