import { DeliveryError, discord } from "./discord.ts";
import { activityUrl, button, card, link, type Reply } from "./cards.ts";
import type { Interaction } from "./chat.ts";
import { Notice, now, once, read, sql, validId } from "./core.ts";

function notice(content: string) {
  return Response.json({ type: 4, data: { content, flags: 64 } });
}

export function mayPost(i: Interaction) {
  if (!i.guild_id || !i.channel_id || !i.member?.permissions) return false;
  // Discord permission bits, checked 2026-12-23. Threads use a separate send permission.
  const bits = BigInt(i.member.permissions);
  const admin = (bits & 8n) !== 0n;
  const thread = [10, 11, 12].includes(i.channel?.type ?? 0);
  const send = thread ? 1n << 38n : 1n << 11n;
  const installed = i.authorizing_integration_owners?.["0"] === i.guild_id;
  return (
    admin ||
    ((bits & send) !== 0n && (installed || (bits & (1n << 50n)) !== 0n))
  );
}

export function addChannelButton(
  i: Interaction,
  uid: string,
  cmd: string,
  payload: Reply,
) {
  if (
    !i.guild_id ||
    !i.channel_id ||
    !["status", "activity", "recent"].includes(cmd)
  )
    return;
  // The private link button holds the exact ID that passed the owner check.
  const row = payload.components.at(-1);
  if (!row || row.components.length >= 5) return;
  const prefix = "activity-link:" + uid + ":";
  const source = row.components.find(
    (c) => "custom_id" in c && c.custom_id.startsWith(prefix),
  );
  const id =
    source && "custom_id" in source
      ? validId(source.custom_id.slice(prefix.length))
      : undefined;
  if (!id && cmd !== "status") return;
  const key = "post-link:" + uid + ":" + i.channel_id + (id ? ":" + id : "");
  const label = !id
    ? "Post link here"
    : cmd === "recent"
      ? "Share #1 to channel"
      : "Share to channel";
  row.components.push(button(label, key, 3));
  if (id)
    payload.content =
      "Share posts the link in <#" +
      i.channel_id +
      "> immediately. Discord can show a preview with your map or stats.";
}

export function channelMessage(id: string) {
  return { content: activityUrl(id), allowed_mentions: { parse: [] } };
}

export async function postLink(env: Env, i: Interaction, uid: string) {
  const match =
    /^(post-link|submit-link):([1-9]\d{0,19}):([1-9]\d{0,19})(?::([1-9]\d{0,19}))?$/.exec(
      i.data?.custom_id ?? "",
    );
  if (!match || match[2] !== uid || match[3] !== i.channel_id || !i.guild_id)
    return new Response(null, { status: 401 });
  if (!mayPost(i))
    return notice(
      "Discord does not allow this channel post. Check message and external app permissions. You can still use Get link.",
    );
  let id = match[4];
  if (i.type === 3 && match[1] === "post-link") {
    if (!id)
      return Response.json({
        type: 9,
        data: {
          custom_id: "submit-link:" + uid + ":" + i.channel_id,
          title: "Post link to this channel",
          components: [
            {
              type: 18,
              label: "Your Strava activity URL or ID",
              description:
                "Everyone in this channel can see the link and its preview. Check your privacy first.",
              component: {
                type: 4,
                style: 1,
                custom_id: "activity",
                required: true,
                max_length: 512,
                placeholder: "https://www.strava.com/activities/123456789",
              },
            },
          ],
        },
      });
  } else if (i.type === 5 && match[1] === "submit-link") {
    const input =
      i.data?.components
        ?.find((row) => row.component?.custom_id === "activity")
        ?.component?.value?.trim() ?? "";
    const parsed =
      /^(?:https:\/\/(?:www\.)?strava\.com\/activities\/)?([1-9]\d{0,19})\/?(?:[?#]\S*)?$/i.exec(
        input,
      );
    if (!parsed)
      return notice(
        "No post. Enter a numeric activity ID or the full Strava activity URL.",
      );
    id = parsed[1];
  } else return new Response(null, { status: 400 });
  if (!(await once(env, i.id))) return notice("This request has already run.");
  return Response.json({ type: 4, data: channelMessage(id) });
}

type Destination = { channel: string; blocked: number };

export async function autoControls(
  env: Env,
  i: Interaction,
  uid: string,
  payload: Reply,
) {
  const dest = await sql(
    env,
    "SELECT channel,blocked FROM channel_preferences WHERE uid=?",
    uid,
  ).first<Destination>();
  const status = dest
    ? (dest.blocked ? "Paused" : "On") + " · <#" + dest.channel + ">"
    : "Off";
  payload.embeds[0].description += "\nAutomatic posts   " + status;
  if (dest) {
    payload.components.push({
      type: 1,
      components: [
        button(
          "Stop automatic posts",
          "auto:off:" + uid + ":" + dest.channel,
          4,
        ),
      ],
    });
  } else if (i.guild_id && i.channel_id) {
    payload.components.push({
      type: 1,
      components: [
        button(
          "Set up automatic posts",
          "auto:setup:" + uid + ":" + i.channel_id,
        ),
      ],
    });
  }
}

export async function autoAction(env: Env, i: Interaction, uid: string) {
  const match =
    /^auto:(setup|enable|off):([1-9]\d{0,19}):([1-9]\d{0,19})(?::([1-9]\d{0,19}))?$/.exec(
      i.data?.custom_id ?? "",
    );
  if (!match || match[2] !== uid)
    throw new Notice("Use your own /pace status reply.");
  const [, action, , channel, expected] = match;
  if (action === "off") {
    const removed = await sql(
      env,
      "DELETE FROM channel_preferences WHERE uid=? AND channel=? RETURNING uid",
      uid,
      channel,
    ).first();
    if (!removed)
      throw new Notice("This choice has expired. Check /pace status.");
    return card(
      "Automatic posts off",
      "Pacebird removed your queued channel posts. Your private alerts have not changed.",
    );
  }
  if (!i.guild_id || i.channel_id !== channel || i.channel?.type !== 0)
    throw new Notice(
      "Use /pace status in the server text channel where you want links.",
    );
  const permissions = BigInt(i.app_permissions ?? "0");
  const accessHelp = () =>
    card(
      "Check bot access",
      "Ask a server manager to install the bot. Give Pacebird View Channel, Send Messages and Embed Links here. Then use /pace status again.",
      [link("Install on server", env.PUBLIC_URL + "/install")],
    );
  if (
    !env.DISCORD_BOT_TOKEN ||
    i.authorizing_integration_owners?.["0"] !== i.guild_id ||
    (!(permissions & 8n) && (permissions & 19456n) !== 19456n)
  )
    return accessHelp();
  if (!mayPost(i))
    throw new Notice("You need permission to send messages in this channel.");
  const athlete = await sql(
    env,
    "SELECT athlete FROM accounts WHERE uid=?",
    uid,
  ).first<string>("athlete");
  if (!athlete) throw new Notice("Use /pace connect first.");
  if (action === "setup")
    return card(
      "Automatic posts",
      "Pacebird will post a link in <#" +
        channel +
        "> for each new Strava activity you share with **Everyone**. Discord can show a preview with your map or stats. Anyone in this channel can see it.\n\nCheck your Strava privacy first. Use /pace status to stop future posts.",
      [
        button(
          "Enable in this channel",
          "auto:enable:" + uid + ":" + channel + ":" + athlete,
          1,
        ),
      ],
    );
  if (athlete !== expected)
    throw new Notice("Your account changed. Use /pace status again.");
  // A commands-only installation can send interaction replies without bot access.
  try {
    const dest = JSON.parse(
      await read(await discord(env, "channels/" + channel)),
    );
    if (dest.id !== channel || dest.guild_id !== i.guild_id || dest.type !== 0)
      return accessHelp();
  } catch (error) {
    if (error instanceof DeliveryError && error.blocked) return accessHelp();
    throw new Notice("Discord could not verify the channel. Try again later.");
  }
  const saved = await sql(
    env,
    `INSERT OR IGNORE INTO channel_preferences(uid,guild,channel,since)
    SELECT uid,?,?,? FROM accounts WHERE uid=? AND athlete=? RETURNING uid`,
    validId(i.guild_id),
    channel,
    now(),
    uid,
    athlete,
  ).first();
  if (!saved)
    throw new Notice(
      "Check /pace status. Stop the current destination before you select another one.",
    );
  return card(
    "Automatic posts on",
    "Pacebird will post links for new activities with **Everyone** visibility in <#" +
      channel +
      ">. Use /pace status to stop posts.",
    [button("Stop automatic posts", "auto:off:" + uid + ":" + channel, 4)],
  );
}
