import { DeliveryError, discord } from "./discord.ts";
import { account } from "./account.ts";
import { fitness } from "./fitness.ts";
import { channelMessage } from "./channel.ts";
import { activityUrl, button, card, getLinkButton, link } from "./cards.ts";
import { bytes, digest, hex, Notice, now, read, sql, validId } from "./core.ts";
import { encryptResult, decryptResult } from "./vault.ts";

const guide =
  "https://support.strava.com/en-us/articles/15401717-how-do-i-get-and-share-links-from-strava";
const instructions = [
  "**Share with friends**",
  "1. Check who can see your activity and map on Strava.",
  "2. Use `/pace recent` in your Discord channel. Open the activity. Select **Share to channel**. Discord can show a preview.",
  "3. For automatic posts, use `/pace status` in the channel. Select **Set up automatic posts**.",
  "To copy the URL, use **Get link** or your browser’s address bar.",
  "",
  "In the Strava mobile app, you can also tap **Share → Copy Link**.",
  "Strava controls who can open the link. Use `/pace status` to manage private alerts.",
].join("\n");

export async function alertControls(env: Env, uid: string) {
  const pref = await sql(
    env,
    "SELECT blocked FROM alert_preferences WHERE uid=?",
    uid,
  ).first<{ blocked: number }>();
  const enabled = pref?.blocked === 0;
  const state = pref?.blocked
    ? "Paused. Allow direct messages from Pacebird and try again."
    : enabled
      ? "On"
      : "Off";
  return {
    state,
    control: enabled
      ? button("Turn off alerts", "alerts:off")
      : button("Enable private alerts", "alerts:on", 1),
  };
}

export async function setAlerts(env: Env, uid: string, action: string) {
  if (action === "off") {
    await sql(env, "DELETE FROM alert_preferences WHERE uid=?", uid).run();
    return card(
      "Private alerts off",
      "Use `/pace status` to enable alerts again.",
    );
  }
  if (action !== "on" || !env.DISCORD_BOT_TOKEN)
    throw new Notice("Private alerts are unavailable.");
  await sql(
    env,
    `INSERT INTO alert_preferences(uid,since) VALUES (?,?)
 ON CONFLICT(uid) DO UPDATE SET blocked=0,since=excluded.since WHERE blocked=1`,
    uid,
    now(),
  ).run();
  return card(
    "Private alerts on",
    "Pacebird will send you a direct message for each new activity that Strava reports.\n\n" +
      instructions,
    [button("Turn off alerts", "alerts:off"), link("Strava guide", guide)],
  );
}

const targets = ["alert", "channel"] as const;
type Target = (typeof targets)[number];

type Event = {
  aspect_type: string;
  object_id: number | string;
  owner_id: number | string;
  event_time?: number;
};
export async function queueActivity(env: Env, event: Event) {
  const owner = validId(event.owner_id);
  const time = now();
  const preference = await sql(
    env,
    `UPDATE accounts SET cache_version=hex(randomblob(16))
 WHERE athlete=? RETURNING uid`,
    owner,
  ).first<{ uid: string }>();
  if (!preference || !["create", "delete"].includes(event.aspect_type)) return;
  const id = validId(event.object_id);
  const uid = preference.uid;
  const key = await digest("activity:" + uid + ":" + owner + ":" + id);
  if (event.aspect_type === "delete") {
    await env.DB.batch(
      targets.map((target) =>
        sql(env, "DELETE FROM " + target + "_jobs WHERE event_key=?", key),
      ),
    );
    return;
  }
  // Strava sends UTC seconds. Ignore old events and any that precede consent.
  const created = event.event_time;
  if (
    !Number.isSafeInteger(created) ||
    created === undefined ||
    created < time - 3600 ||
    created > time + 300
  )
    return;
  const box = hex(await encryptResult(env, key, id));
  // Commit both destinations together. An account can use either or both.
  const added = await env.DB.batch(
    targets.map((target) =>
      sql(
        env,
        `INSERT OR IGNORE INTO ${target}_jobs(event_key,uid,box,due,expires)
 SELECT ?,p.uid,?,?,? FROM ${target}_preferences p JOIN accounts a ON a.uid=p.uid
 WHERE p.uid=? AND a.athlete=? AND p.since<=? AND p.blocked=0`,
        key,
        box,
        time,
        time + 86400,
        uid,
        owner,
        created,
      ),
    ),
  );
  return added.some((result) => result.meta.changes > 0) ? key : undefined;
}

type Job = { uid: string; box: string; attempts: number };

async function directMessage(env: Env, uid: string, activity: string) {
  const dm = await discord(env, "users/@me/channels", { recipient_id: uid });
  const channel = JSON.parse(await read(dm)) as {
    id: string;
    type: number;
    recipients?: { id: string }[];
  };
  if (
    channel.type !== 1 ||
    channel.recipients?.length !== 1 ||
    channel.recipients[0].id !== uid
  )
    throw new DeliveryError(true, 0);
  const url = activityUrl(activity);
  const message = card("New Strava activity", url + "\n\n" + instructions, [
    link("View on Strava", url),
    getLinkButton(uid, activity),
    button("Activity details", "activity:" + activity),
    button("Turn off alerts", "alerts:off"),
  ]);
  return { channel: validId(channel.id), message };
}

async function automaticMessage(env: Env, uid: string, activity: string) {
  const dest = await sql(
    env,
    "SELECT channel,guild,since FROM channel_preferences WHERE uid=? AND blocked=0",
    uid,
  ).first<{ channel: string; guild: string; since: number }>();
  const a = await account(env, uid);
  if (!dest || !a) return;
  // The webhook has no visibility field. Require a matching public activity.
  const record = await fitness(
    env,
    a,
  )<{
    id: string | number;
    athlete?: { id: string | number };
    visibility?: string;
    private?: boolean;
    start_date: string;
  }>("/activities/" + activity);
  if (
    record.visibility !== "everyone" ||
    record.private === true ||
    String(record.id) !== activity ||
    String(record.athlete?.id) !== a.athlete ||
    !(Date.parse(record.start_date) >= dest.since * 1000)
  )
    return;
  // Stop if the athlete has left the server or the bot has lost access.
  const member = await discord(
    env,
    "guilds/" + validId(dest.guild) + "/members/" + validId(uid),
  );
  const data = JSON.parse(await read(member));
  if (data?.user?.id !== uid || data.pending) throw new DeliveryError(true, 0);
  return { channel: validId(dest.channel), message: channelMessage(activity) };
}

export async function deliverAlert(env: Env, key: string) {
  await Promise.all(targets.map((target) => deliver(env, key, target)));
}

async function deliver(env: Env, key: string, target: Target) {
  const jobs = target + "_jobs";
  const prefs = target + "_preferences";
  // A lease keeps webhook delivery and the scheduled retry from sending the same alert.
  const job = await sql(
    env,
    `UPDATE ${jobs} SET attempts=attempts+1,due=?
 WHERE event_key=? AND box IS NOT NULL AND due<=? AND expires>? AND attempts<4
 AND uid IN (SELECT uid FROM ${prefs} WHERE blocked=0)
 RETURNING uid,box,attempts`,
    now() + 60,
    key,
    now(),
    now(),
  ).first<Job>();
  if (!job) return;
  try {
    const activity = validId(
      await decryptResult<string>(env, key, bytes(job.box).buffer),
    );
    const outgoing =
      target === "alert"
        ? await directMessage(env, job.uid, activity)
        : await automaticMessage(env, job.uid, activity);
    if (outgoing) {
      const stillActive = await sql(
        env,
        `SELECT 1 FROM ${jobs} j JOIN ${prefs} p ON p.uid=j.uid
 WHERE j.event_key=? AND j.box=? AND p.blocked=0`,
        key,
        job.box,
      ).first();
      if (!stillActive) return;
      const receipt = await discord(
        env,
        "channels/" + outgoing.channel + "/messages",
        {
          ...outgoing.message,
          nonce: (target === "alert" ? "a" : "c") + key.slice(0, 24),
          enforce_nonce: true,
        },
      );
      await receipt.body?.cancel();
    }
    await sql(
      env,
      `UPDATE ${jobs} SET box=NULL WHERE event_key=? AND box=?`,
      key,
      job.box,
    ).run();
  } catch (error) {
    const blocked = error instanceof DeliveryError && error.blocked;
    console.warn({
      event: blocked ? "alert_blocked" : "alert_delivery_failed",
      target,
      attempt: job.attempts,
    });
    if (blocked) {
      await env.DB.batch([
        sql(
          env,
          `UPDATE ${prefs} SET blocked=1 WHERE uid=? AND EXISTS (SELECT 1 FROM ${jobs} WHERE event_key=? AND box=?)`,
          job.uid,
          key,
          job.box,
        ),
        sql(
          env,
          `DELETE FROM ${jobs} WHERE uid=? AND uid IN (SELECT uid FROM ${prefs} WHERE blocked=1)`,
          job.uid,
        ),
      ]);
    } else {
      const delay = Math.max(
        60 * 2 ** (job.attempts - 1),
        error instanceof DeliveryError ? error.delay : 0,
      );
      await sql(
        env,
        `UPDATE ${jobs} SET box=CASE WHEN attempts>=4 THEN NULL ELSE box END,due=? WHERE event_key=? AND box=?`,
        now() + delay,
        key,
        job.box,
      ).run();
    }
  }
}

export async function retryAlerts(env: Env) {
  for (const target of targets) {
    const jobs = await sql(
      env,
      `SELECT event_key FROM ${target}_jobs WHERE box IS NOT NULL AND due<=?
 AND expires>? AND attempts<4 ORDER BY due LIMIT 5`,
      now(),
      now(),
    ).all<{ event_key: string }>();
    await Promise.all(
      jobs.results.map((j) => deliver(env, j.event_key, target)),
    );
  }
}
