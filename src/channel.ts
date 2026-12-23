import { activityUrl, button, type Reply } from "./cards.ts";
import type { Interaction } from "./chat.ts";
import { once, validId } from "./core.ts";

function notice(content: string) {
  return Response.json({ type: 4, data: { content, flags: 64 } });
}

function mayPost(i: Interaction) {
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
  // Only an ID the person typed into a slash command can go straight to the channel.
  // Buttons on API results open an empty form. Do not read the card or its URL.
  const typed =
    i.type === 2 && cmd === "activity"
      ? i.data?.options?.[0].options?.find((o) => o.name === "id")?.value
      : undefined;
  const key =
    "post-link:" +
    uid +
    ":" +
    i.channel_id +
    (typed ? ":" + validId(typed) : "");
  const row = payload.components.at(-1);
  if (row && row.components.length < 5)
    row.components.push(button("Post link here", key, 3));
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
                "Everyone in this channel will see the link. Check your activity privacy first.",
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
  // SUPPRESS_EMBEDS keeps stats, location previews and maps out of the channel.
  return Response.json({
    type: 4,
    data: {
      content: activityUrl(id),
      flags: 4,
      allowed_mentions: { parse: [] },
    },
  });
}
