import { parse } from "lossless-json";

export class Notice extends Error {}
export const now = () => Math.floor(Date.now() / 1000);
export const utf = new TextEncoder();
export const hex = (a: Uint8Array) =>
  Array.from(a, (x) => x.toString(16).padStart(2, "0")).join("");
export const bytes = (s: string) =>
  Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(s: string) {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf.encode(s))),
  );
}
export function sql(env: Env, q: string, ...values: (string | number)[]) {
  return env.DB.prepare(q).bind(...values);
}
export function decode(raw: string) {
  return parse(raw, null, (n) => (/^-?\d{16,}$/.test(n) ? n : Number(n)));
}
export async function read(r: Request | Response, max = 65536) {
  const reader = r.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let s = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return s + decoder.decode();
    max -= value.byteLength;
    if (max < 0) {
      await reader.cancel();
      throw new Notice("This response exceeds the size limit.");
    }
    s += decoder.decode(value, { stream: true });
  }
}
export function validId(value: unknown): string {
  const id = String(value);
  if (!/^[1-9]\d{0,19}$/.test(id)) throw new Notice("Enter a numeric ID.");
  return id;
}
export async function reserve(
  env: Env,
  bucket: string,
  seconds: number,
  limit: number,
) {
  const expires = (Math.floor(now() / seconds) + 1) * seconds;
  const ok = await sql(
    env,
    `INSERT INTO quotas VALUES (?,1,?)
 ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN quotas.expires<=? THEN 1 ELSE hits+1 END,expires=excluded.expires
 WHERE quotas.expires<=? OR hits<? RETURNING hits`,
    bucket,
    expires,
    now(),
    now(),
    limit,
  ).first();
  if (!ok) throw new Notice(`Request limit. Try again <t:${expires}:R>.`);
}
export async function once(env: Env, id: string, ttl = 600) {
  return !!(await sql(
    env,
    "INSERT OR IGNORE INTO receipts VALUES (?,?) RETURNING id",
    id,
    now() + ttl,
  ).first());
}
export async function clean(env: Env) {
  await env.DB.batch(
    ["links", "receipts", "quotas", "requests", "alert_jobs", "channel_jobs"]
      .map((t) => sql(env, `DELETE FROM ${t} WHERE expires<=?`, now()))
      .concat(sql(env, "DELETE FROM meetups WHERE starts<=?", now() - 86400)),
  );
}
export async function erase(env: Env, uid: string) {
  await env.DB.batch(
    ["links", "accounts", "guests", "meetups"]
      .map((table) =>
        sql(
          env,
          `DELETE FROM ${table} WHERE ${table === "meetups" ? "host" : "uid"}=?`,
          uid,
        ),
      )
      .concat(
        sql(
          env,
          "DELETE FROM quotas WHERE bucket IN (?,?)",
          "user:" + uid,
          "connect:" + (await digest(uid)),
        ),
      ),
  );
}
