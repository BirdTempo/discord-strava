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
const channelButton = (payload) =>
  payload.components
    .flatMap((r) => r.components)
    .find((c) => c.label === "Post link here");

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
      options: [{ name: "activity", options: [{ name: "id", value: "314" }] }],
    },
  };
  assert.equal((await (await send(cmd)).json()).data.flags, 64);
  const button = channelButton(JSON.parse(calls.at(-1).body));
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
      flags: 4,
      allowed_mentions: { parse: [] },
    },
  });
  assert.equal((await (await send(action)).json()).data.flags, 64);
  assert.equal(calls.length, 3);
});

test("status and recent cards ask for a user-supplied link and never publish API data", async (t) => {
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
  await send({ ...server, id: "80", type: 3, data: { custom_id: "recent" } });
  const button = channelButton(JSON.parse(calls.at(-1).body));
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
    flags: 4,
    allowed_mentions: { parse: [] },
  });
  assert.equal(calls.length, 4);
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
