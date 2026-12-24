import {
  addChannelButton,
  mayPost,
  postLink,
  autoAction,
  autoControls,
} from "./channel.ts";
import { channelCommands } from "./catalog.ts";
import { noChannelResult } from "./browse.ts";
import { execute, executeChannel, groupActions } from "./commands.ts";
import { activityUrl, card, type Args, type Reply } from "./cards.ts";
import { bytes, Notice, now, once, read, utf, validId } from "./core.ts";
export type Interaction = {
  type: number;
  id: string;
  application_id: string;
  token: string;
  guild_id?: string;
  app_permissions?: string;
  channel_id?: string;
  channel?: { type: number };
  authorizing_integration_owners?: Record<string, string>;
  member?: { user: { id: string }; permissions?: string };
  user?: { id: string };
  data?: {
    resolved?: {
      attachments?: Record<
        string,
        { filename: string; size: number; url: string }
      >;
    };
    name?: string;
    custom_id?: string;
    components?: { component?: { custom_id: string; value: string } }[];
    options?: {
      name: string;
      options?: { name: string; value: string | boolean | number }[];
    }[];
  };
};
const denied = () => new Response(null, { status: 401 });

async function verify(req: Request, raw: string, env: Env) {
  const ts = req.headers.get("x-signature-timestamp") ?? "";
  const signature = req.headers.get("x-signature-ed25519") ?? "";
  if (
    !/^\d{10}$/.test(ts) ||
    Math.abs(now() - Number(ts)) > 300 ||
    !/^[0-9a-f]{128}$/i.test(signature)
  )
    return false;
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(env.DISCORD_PUBLIC_KEY),
    "Ed25519",
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "Ed25519",
    key,
    bytes(signature),
    utf.encode(ts + raw),
  );
}

// Discord accepts a local attachment inside the private interaction reply.
function encodeReply(payload: Reply) {
  if (payload.route) {
    const { route, ...base } = payload;
    const [first, ...others] = route.lines;
    const summary = base.embeds[0];
    const filename = "route.png";
    const data = {
      ...base,
      embeds: [
        {
          ...summary,
          description: "1. " + first,
          image: { url: "attachment://" + filename },
          footer: {
            text:
              "Green start   ·   Coral finish   ·   " +
              route.label +
              " per square   ·   ↑ North",
          },
        },
        ...(others.length
          ? [
              {
                description: others
                  .map((line, i) => i + 2 + ". " + line)
                  .join("\n\n"),
                color: summary.color,
                footer: summary.footer,
              },
            ]
          : []),
      ],
      attachments: [
        {
          id: 0,
          filename,
          description:
            "Route of activity 1. North is up. Each square represents " +
            route.label +
            ".",
        },
      ],
    };
    const form = new FormData();
    form.set("payload_json", JSON.stringify(data));
    form.set("files[0]", route.image, filename);
    return { body: form };
  }
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}

async function deliver(
  env: Env,
  i: Interaction,
  uid: string,
  cmd: string,
  args: Args,
  update: boolean,
  view: "channel" | "blocked" | "private",
) {
  const endpoint =
    "https://discord.com/api/v10/webhooks/" +
    env.DISCORD_APPLICATION_ID +
    "/" +
    encodeURIComponent(i.token);
  let payload: Reply;
  try {
    if (!(await once(env, i.id))) return;
    if (view === "channel") {
      payload = await executeChannel(env, uid, cmd, args);
    } else {
      payload =
        cmd === "auto" && i.type === 3
          ? await autoAction(env, i, uid)
          : await execute(env, uid, cmd, args);
      if (cmd === "status") await autoControls(env, i, uid, payload);
      if (view === "blocked")
        payload.content =
          "Only you can see this result. Check Send Messages and Use External Apps, or ask a manager to install Pacebird on the server.";
      else addChannelButton(i, uid, cmd, payload);
    }
  } catch (e) {
    if (!(e instanceof Notice))
      console.error({ event: "command_error", command: cmd });
    payload =
      view === "channel"
        ? noChannelResult()
        : card(
            "Pacebird",
            e instanceof Notice
              ? e.message
              : "Request failed. Check Strava before you retry a change.",
          );
    if (update) {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, flags: 64 }),
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) console.error({ event: "notice_failed", status: r.status });
      return;
    }
  }
  // Discord requires an initial reply within 3 s. Patch only after the deferred reply exists.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(endpoint + "/messages/@original", {
        method: "PATCH",
        ...encodeReply(payload),
        signal: AbortSignal.timeout(2800),
      });
      if (r.ok) return;
      if (
        payload.route &&
        [400, 403, 413, 415].includes(r.status) &&
        attempt < 2
      ) {
        const { route, ...textOnly } = payload;
        payload = textOnly;
        continue;
      }
      if ((![404, 429].includes(r.status) && r.status < 500) || attempt === 2) {
        console.error({ event: "reply_failed", status: r.status });
        return;
      }
      const seconds = Number(r.headers.get("retry-after")) || 0.3;
      if (seconds > 3) return;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    } catch {
      if (attempt === 2) console.error({ event: "reply_timeout" });
    }
  }
}

export async function interact(env: Env, req: Request, ctx: ExecutionContext) {
  const raw = await read(req);
  if (!(await verify(req, raw, env))) return denied();
  const i: Interaction = JSON.parse(raw);
  if (i.application_id !== env.DISCORD_APPLICATION_ID) return denied();
  if (i.type === 1) return Response.json({ type: 1 });
  const uid = validId(i.member?.user.id ?? i.user?.id);
  validId(i.id);
  if (
    (i.type === 3 || i.type === 5) &&
    /^(post-link|submit-link):/.test(i.data?.custom_id ?? "")
  )
    return postLink(env, i, uid);
  let cmd: string, args: Args;
  if (i.type === 2 && i.data?.name === "pace" && i.data.options?.[0]) {
    const option = i.data.options[0];
    cmd = option.name;
    args = Object.fromEntries(
      (option.options ?? []).map((o) => [o.name, String(o.value)]),
    );
    if (cmd === "upload") {
      const file = i.data.resolved?.attachments?.[args.file];
      if (file)
        Object.assign(args, {
          filename: file.filename,
          size: String(file.size),
          url: file.url,
        });
    }
    if (cmd === "meetup") args.id = i.id;
  } else if (i.type === 3 && i.data?.custom_id) {
    if (i.data.custom_id.startsWith("activity-link:")) {
      const target = /^activity-link:([1-9]\d{0,19}):([1-9]\d{0,19})$/.exec(
        i.data.custom_id,
      );
      if (!target || target[1] !== uid) return denied();
      // Keep the URL alone in an ephemeral message. Suppress link previews.
      return Response.json({
        type: 4,
        data: {
          content: activityUrl(target[2]),
          flags: 64 | 4,
          allowed_mentions: { parse: [] },
        },
      });
    }
    let key = i.data.custom_id;
    if (key.startsWith("personal:")) {
      const [, owner, target, ...rest] = key.split(":");
      if (owner !== uid || !channelCommands.has(target))
        return Response.json({
          type: 4,
          data: {
            flags: 64,
            content:
              "Only the athlete can open this private view. Use the Strava link above.",
          },
        });
      key = [target, ...rest].join(":");
    }
    const [action, id, page, before] = key.split(":");
    cmd = action;
    args = cmd === "stats" ? { sport: id } : { id, page, before };
  } else return new Response(null, { status: 400 });
  // Discord fixes visibility at defer time. Component clicks always open personal views privately.
  const view =
    i.type === 2 &&
    i.guild_id &&
    i.channel_id &&
    channelCommands.has(cmd) &&
    args.private !== "true"
      ? mayPost(i)
        ? "channel"
        : "blocked"
      : "private";
  const publish = cmd === "meetup" && i.type === 2;
  const update = groupActions.includes(cmd) && i.type === 3;
  if (
    publish &&
    (!i.guild_id || i.authorizing_integration_owners?.["0"] !== i.guild_id)
  )
    return Response.json({
      type: 4,
      data: {
        content: "Install Pacebird on the server to publish a meetup.",
        flags: 64,
      },
    });
  ctx.waitUntil(
    deliver(env, i, uid, cmd, args, update, view).catch(() =>
      console.error({ event: "delivery_failed" }),
    ),
  );
  return Response.json(
    update
      ? { type: 6 }
      : { type: 5, data: { flags: publish || view === "channel" ? 0 : 64 } },
  );
}
