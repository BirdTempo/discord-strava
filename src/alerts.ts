import { activityUrl, button, card, getLinkButton, link } from "./cards.ts";
import { bytes, digest, hex, Notice, now, read, sql, validId } from "./core.ts";
import { encryptResult, decryptResult } from "./vault.ts";

const guide =
  "https://support.strava.com/en-us/articles/15401717-how-do-i-get-and-share-links-from-strava";
const instructions = [
  "**Share with friends**",
  "1. Check who can see your activity and map on Strava.",
  "2. Select **Get link** in the alert. Copy the private reply. You can also copy the URL from your browser’s address bar.",
  "3. Paste the link in your Discord channel. Check the preview before you send it.",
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
    await sql(env, "DELETE FROM alert_jobs WHERE event_key=?", key).run();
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
  const added = await sql(
    env,
    `INSERT OR IGNORE INTO alert_jobs(event_key,uid,box,due,expires)
 SELECT ?,p.uid,?,?,? FROM alert_preferences p JOIN accounts a ON a.uid=p.uid
 WHERE p.uid=? AND a.athlete=? AND p.since<=? AND p.blocked=0 RETURNING event_key`,
    key,
    box,
    time,
    time + 86400,
    uid,
    owner,
    created,
  ).first();
  return added ? key : undefined;
}

class DeliveryError extends Error {
  blocked: boolean;
  delay: number;
  constructor(blocked: boolean, delay: number) {
    super("Discord delivery failed");
    this.blocked = blocked;
    this.delay = delay;
  }
}
async function post(env: Env, path: string, body: object) {
  const response = await fetch("https://discord.com/api/v10/" + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const retry = Math.ceil(Number(response.headers.get("retry-after")) || 0);
    await response.body?.cancel();
    throw new DeliveryError(response.status === 403, retry);
  }
  return response;
}

export async function deliverAlert(env: Env, key: string) {
  // A lease keeps webhook delivery and the scheduled retry from sending the same alert.
  const job = await sql(
    env,
    `UPDATE alert_jobs SET attempts=attempts+1,due=?
 WHERE event_key=? AND box IS NOT NULL AND due<=? AND expires>? AND attempts<4
 AND uid IN (SELECT uid FROM alert_preferences WHERE blocked=0)
 RETURNING uid,box,attempts`,
    now() + 60,
    key,
    now(),
    now(),
  ).first<{ uid: string; box: string; attempts: number }>();
  if (!job) return;
  try {
    const activity = validId(
      await decryptResult<string>(env, key, bytes(job.box).buffer),
    );
    const dm = await post(env, "users/@me/channels", { recipient_id: job.uid });
    const channel = JSON.parse(await read(dm)) as {
      id: string;
      type: number;
      recipients?: { id: string }[];
    };
    // Never accept a channel ID from the webhook or the caller.
    if (
      channel.type !== 1 ||
      channel.recipients?.length !== 1 ||
      channel.recipients[0].id !== job.uid
    )
      throw new DeliveryError(true, 0);
    const stillActive = await sql(
      env,
      `SELECT 1 FROM alert_jobs j JOIN alert_preferences p ON p.uid=j.uid
 WHERE j.event_key=? AND j.box=? AND p.blocked=0`,
      key,
      job.box,
    ).first();
    if (!stillActive) return;
    const url = activityUrl(activity);
    const message = card("New Strava activity", url + "\n\n" + instructions, [
      link("View on Strava", url),
      getLinkButton(job.uid, activity),
      button("Activity details", "activity:" + activity),
      button("Turn off alerts", "alerts:off"),
    ]);
    const receipt = await post(
      env,
      "channels/" + validId(channel.id) + "/messages",
      { ...message, nonce: key.slice(0, 24), enforce_nonce: true },
    );
    await receipt.body?.cancel();
    await sql(
      env,
      "UPDATE alert_jobs SET box=NULL WHERE event_key=?",
      key,
    ).run();
  } catch (error) {
    const blocked = error instanceof DeliveryError && error.blocked;
    console.warn({
      event: blocked ? "alert_blocked" : "alert_delivery_failed",
      attempt: job.attempts,
    });
    if (blocked) {
      await env.DB.batch([
        sql(
          env,
          "UPDATE alert_preferences SET blocked=1 WHERE uid=? AND EXISTS (SELECT 1 FROM alert_jobs WHERE event_key=? AND box=?)",
          job.uid,
          key,
          job.box,
        ),
        sql(
          env,
          "DELETE FROM alert_jobs WHERE uid=? AND uid IN (SELECT uid FROM alert_preferences WHERE blocked=1)",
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
        "UPDATE alert_jobs SET box=CASE WHEN attempts>=4 THEN NULL ELSE box END,due=? WHERE event_key=? AND box=?",
        now() + delay,
        key,
        job.box,
      ).run();
    }
  }
}

export async function retryAlerts(env: Env) {
  const jobs = await sql(
    env,
    `SELECT event_key FROM alert_jobs WHERE box IS NOT NULL AND due<=?
 AND expires>? AND attempts<4 ORDER BY due LIMIT 5`,
    now(),
    now(),
  ).all<{ event_key: string }>();
  await Promise.all(jobs.results.map((j) => deliverAlert(env, j.event_key)));
}
