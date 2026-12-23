import { deliverAlert, queueActivity } from "./alerts.ts";
import {
  decode,
  digest,
  erase,
  Notice,
  now,
  random,
  read,
  sql,
  validId,
} from "./core.ts";
import { open, seal, type Tokens } from "./vault.ts";

export type Account = {
  cache_version: string;
  uid: string;
  athlete: string;
  vault: string;
  expires: number;
  scopes: string;
  units: "imperial" | "metric";
};
type Grant = Tokens & { expires_at: number; athlete?: { id: string | number } };
export const account = (env: Env, uid: string) =>
  sql(env, "SELECT * FROM accounts WHERE uid=?", uid).first<Account>();
export const reconnect = "Use `/pace connect` to authorize Pacebird.";
export function configured(env: Env) {
  return !!(
    env.STRAVA_CLIENT_ID &&
    env.STRAVA_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/i.test(env.DISCORD_PUBLIC_KEY) &&
    env.DISCORD_APPLICATION_ID &&
    env.VAULT_KEY &&
    env.HOOK_KEY
  );
}
async function grant(env: Env, props: Record<string, string>) {
  const r = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5500),
    body: new URLSearchParams({
      client_id: env.STRAVA_CLIENT_ID,
      client_secret: env.STRAVA_CLIENT_SECRET,
      ...props,
    }),
  });
  if (!r.ok)
    throw new Notice(
      r.status === 400 || r.status === 401
        ? reconnect
        : "Strava cannot authorize this request. Try again later.",
    );
  const t = decode(await read(r, 262144)) as Grant;
  if (!t?.access_token || !t.refresh_token || !(t.expires_at > now()))
    throw new Notice(reconnect);
  return t;
}
export async function begin(env: Env, uid: string, level: string) {
  const state = random();
  const pin = random().slice(0, 8);
  const scopes = ["read", "activity:read"];
  if (level === "private" || level === "full")
    scopes.push("read_all", "profile:read_all", "activity:read_all");
  if (level === "edit" || level === "full")
    scopes.push("activity:write", "profile:write");
  await sql(
    env,
    "INSERT OR REPLACE INTO links(uid,state,expires) VALUES (?,?,?)",
    uid,
    await digest(state + pin + scopes.join(",")),
    now() + 600,
  ).run();
  return {
    pin,
    url:
      env.PUBLIC_URL +
      "/connect?" +
      new URLSearchParams({ state, scope: scopes.join(",") }),
  };
}
export async function authorize(env: Env, request: Request) {
  if (request.headers.get("origin") !== env.PUBLIC_URL)
    throw new Notice(
      "Your browser hid or changed the request origin. Open the latest Discord link in your regular browser. Enter the code there.",
    );
  const form = new URLSearchParams(await read(request, 2048));
  const pin = form.get("pin")?.trim().toLowerCase();
  const state = form.get("state"),
    scope = form.get("scope") ?? "";
  if (!state || !pin || !/^([a-z_:]+,)*[a-z_:]+$/.test(scope))
    throw new Notice(reconnect);
  const browser = random(),
    nonce = random();
  const ok = await sql(
    env,
    "UPDATE links SET state=?,browser=? WHERE state=? AND browser IS NULL AND expires>? RETURNING uid",
    await digest(nonce),
    await digest(browser),
    await digest(state + pin + scope),
    now(),
  ).first();
  if (!ok) throw new Notice("Invalid code or expired link. " + reconnect);
  const params = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    redirect_uri: env.PUBLIC_URL + "/oauth/callback",
    response_type: "code",
    approval_prompt: "force",
    scope,
    state: nonce,
  });
  return new Response(null, {
    status: 303,
    headers: {
      Location: "https://www.strava.com/oauth/authorize?" + params,
      "Set-Cookie":
        "__Host-pace=" +
        browser +
        "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600",
    },
  });
}
export async function callback(env: Env, req: Request) {
  const p = new URL(req.url).searchParams;
  const cookie = req.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)__Host-pace=([0-9a-f]{64})(?:;|$)/)?.[1];
  if (!cookie || !p.has("state")) throw new Notice(reconnect);
  const state = await digest(p.get("state")!);
  const row = await sql(
    env,
    "UPDATE links SET browser=NULL WHERE state=? AND browser=? AND expires>? RETURNING uid",
    state,
    await digest(cookie),
    now(),
  ).first<{ uid: string }>();
  if (!row) throw new Notice("This link expired. " + reconnect);
  const scopes =
    p
      .get("scope")
      ?.split(/[ ,]+/)
      .filter((s) =>
        /^(?:read(?:_all)?|(?:activity|profile):(?:read(?:_all)?|write))$/.test(
          s,
        ),
      ) ?? [];
  if (!p.get("code") || !scopes.some((s) => s.startsWith("activity:read")))
    throw new Notice("Allow activity access. " + reconnect);
  const t = await grant(env, {
    grant_type: "authorization_code",
    code: p.get("code")!,
  });
  const athlete = validId(t.athlete?.id);
  const box = await seal(env, row.uid + ":" + athlete, t);
  // A disconnect or a second link request can cancel this exchange.
  const [result] = await env.DB.batch([
    sql(
      env,
      `INSERT OR IGNORE INTO accounts(uid,athlete,vault,expires,scopes)
 SELECT uid,?,?,?,? FROM links WHERE state=? AND expires>?
 ON CONFLICT(uid) DO UPDATE SET vault=excluded.vault,expires=excluded.expires,scopes=excluded.scopes,lease=0 WHERE athlete=excluded.athlete`,
      athlete,
      box,
      t.expires_at,
      scopes.join(","),
      state,
      now(),
    ),
    sql(env, "DELETE FROM links WHERE state=?", state),
  ]);
  if (!result.meta.changes)
    throw new Notice(
      "Link failed. Disconnect the previous account before you switch accounts.",
    );
}
export async function token(env: Env, a: Account, force = false) {
  const owner = a.uid + ":" + a.athlete;
  const saved = await open(env, owner, a.vault);
  if (!force && a.expires > now() + 90) return saved.access_token;
  // One refresh can invalidate the old refresh token. Only the lease holder can replace it.
  const locked = await sql(
    env,
    "UPDATE accounts SET lease=? WHERE uid=? AND lease<=? AND vault=? RETURNING uid",
    now() + 12,
    a.uid,
    now(),
    a.vault,
  ).first();
  if (!locked) {
    const current = await account(env, a.uid);
    if (current?.athlete === a.athlete && current.vault !== a.vault)
      return (await open(env, owner, current.vault)).access_token;
    throw new Notice(
      "Your account has a request in progress. Try again in a few seconds.",
    );
  }
  try {
    const next = await grant(env, {
      grant_type: "refresh_token",
      refresh_token: saved.refresh_token,
    });
    const box = await seal(env, owner, next);
    const updated = await sql(
      env,
      "UPDATE accounts SET vault=?,expires=?,lease=0 WHERE uid=? AND vault=? RETURNING uid",
      box,
      next.expires_at,
      a.uid,
      a.vault,
    ).first();
    if (!updated) throw new Notice(reconnect);
    a.vault = box;
    a.expires = next.expires_at;
    return next.access_token;
  } catch (e) {
    await sql(
      env,
      "UPDATE accounts SET lease=0 WHERE uid=? AND vault=?",
      a.uid,
      a.vault,
    ).run();
    throw e;
  }
}
export async function disconnect(env: Env, uid: string) {
  const a = await account(env, uid);
  await erase(env, uid);
  if (a) {
    try {
      const saved = await open(env, uid + ":" + a.athlete, a.vault);
      const r = await fetch("https://www.strava.com/oauth/revoke", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        headers: {
          Authorization:
            "Basic " +
            btoa(env.STRAVA_CLIENT_ID + ":" + env.STRAVA_CLIENT_SECRET),
        },
        body: new URLSearchParams({
          token: saved.refresh_token,
          token_type_hint: "refresh_token",
        }),
      });
      if (!r.ok) throw Error();
    } catch {
      return "Pacebird deleted your local data. Revoke access at https://www.strava.com/settings/apps.";
    }
  }
  return "Pacebird deleted your account data and meetup records. Remove old public invites in Discord.";
}
export async function hook(
  env: Env,
  url: URL,
  req: Request,
  ctx?: ExecutionContext,
) {
  const p = url.searchParams;
  if (
    !env.HOOK_KEY ||
    url.pathname !== "/hooks/" + (await digest(env.HOOK_KEY))
  )
    return new Response(null, { status: 404 });
  if (
    req.method === "GET" &&
    p.get("hub.mode") === "subscribe" &&
    p.get("hub.verify_token") === env.HOOK_KEY &&
    p.has("hub.challenge")
  )
    return Response.json({ "hub.challenge": p.get("hub.challenge") });
  if (req.method !== "POST") return new Response(null, { status: 403 });
  const event = decode(await read(req)) as {
    object_type: string;
    aspect_type: string;
    object_id: number;
    owner_id: number;
    event_time?: number;
    updates?: { authorized?: string };
  };
  if (event?.object_type === "activity") {
    const key = await queueActivity(env, event);
    if (key && ctx)
      ctx.waitUntil(
        deliverAlert(env, key).catch(() =>
          console.error({ event: "alert_task_failed" }),
        ),
      );
  }
  if (
    event?.object_type === "athlete" &&
    event.aspect_type === "update" &&
    String(event.updates?.authorized) === "false" &&
    event.owner_id === event.object_id
  ) {
    const row = await sql(
      env,
      "SELECT uid FROM accounts WHERE athlete=?",
      validId(event.owner_id),
    ).first<{ uid: string }>();
    if (row) await erase(env, row.uid);
  }
  return new Response(null, { status: 200 });
}
