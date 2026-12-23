import type { Account } from "./account.ts";
import { digest, Notice, now, random, sql } from "./core.ts";
import { encryptResult, decryptResult } from "./vault.ts";

export async function invalidate(env: Env, a: Account) {
  const version = random();
  await sql(
    env,
    "UPDATE accounts SET cache_version=? WHERE uid=? AND athlete=?",
    version,
    a.uid,
    a.athlete,
  ).run();
  a.cache_version = version;
}
function lifetime(path: string) {
  if (path.startsWith("/uploads/")) return 5;
  if (path.startsWith("/athlete/activities")) return 120;
  if (path.startsWith("/activities/")) return 600;
  return 300;
}
export async function cached<T>(
  env: Env,
  a: Account,
  path: string,
  load: () => Promise<T>,
): Promise<T> {
  const resource = await digest(
    JSON.stringify([a.uid, a.athlete, a.cache_version, path]),
  );
  const request = new Request(env.PUBLIC_URL + "/_private/" + resource);
  const cache = await caches.open("pacebird-v1");
  async function hit() {
    const response = await cache.match(request);
    if (!response) return;
    try {
      const entry = await decryptResult<{ expires: number; value: T }>(
        env,
        resource,
        await response.arrayBuffer(),
      );
      if (entry.expires > now()) return entry.value;
    } catch {
      await cache.delete(request);
    }
  }
  const value = await hit();
  if (value !== undefined) return value;
  // D1 elects one caller across isolates. A duplicate can reuse the reply at the same edge.
  const owner = random();
  const lock = await sql(
    env,
    `INSERT INTO requests VALUES (?,?,?)
 ON CONFLICT(resource) DO UPDATE SET owner=excluded.owner,expires=excluded.expires
 WHERE requests.expires<=? RETURNING owner`,
    resource,
    owner,
    now() + 25,
    now(),
  ).first();
  if (!lock) {
    for (const ms of [120, 300, 600, 1000]) {
      await new Promise((resolve) => setTimeout(resolve, ms));
      const value = await hit();
      if (value !== undefined) return value;
    }
    throw new Notice(
      "A request for this record is in progress. Try again shortly.",
    );
  }
  try {
    const again = await hit();
    if (again !== undefined) return again;
    const result = await load();
    const ttl = lifetime(path);
    try {
      const sealed = await encryptResult(env, resource, {
        expires: now() + ttl,
        value: result,
      });
      await cache.put(
        request,
        new Response(sealed, {
          headers: { "Cache-Control": "max-age=" + ttl },
        }),
      );
    } catch {
      console.warn({ event: "cache_write_failed" });
    }
    return result;
  } finally {
    await sql(
      env,
      "DELETE FROM requests WHERE resource=? AND owner=?",
      resource,
      owner,
    ).run();
  }
}
