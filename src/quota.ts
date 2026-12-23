import { Notice, now, sql } from "./core.ts";

// Strava and the app owner confirmed these caps on 2026-12-23.
// A response can lower the available budget. It cannot increase these caps.
const caps = { all: [200, 2000], read: [100, 1000] };
const windows = [900, 86400];
const keys = ["15", "Day"];
const reset = (time: number, i: number) =>
  (Math.floor(time / windows[i]) + 1) * windows[i];

export async function budget(env: Env, create: boolean) {
  const time = now();
  const classes = create ? (["all"] as const) : (["all", "read"] as const);
  const limits = classes.flatMap((kind) =>
    caps[kind].map((limit, i) => [kind + keys[i], limit, reset(time, i)]),
  );
  const values = limits.map(() => "(?,?,?)").join(",");
  // Reserve every window in one atomic statement. Never charge a blocked request.
  const result = await sql(
    env,
    `WITH limits(bucket,cap,expires) AS (VALUES ${values})
 INSERT INTO quotas(bucket,hits,expires)
 SELECT bucket,1,expires FROM limits WHERE NOT EXISTS (
 SELECT 1 FROM quotas q LEFT JOIN limits a ON q.bucket=a.bucket
 WHERE q.expires>? AND (q.bucket='pause' OR q.hits>=a.cap))
 ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN quotas.expires<=? THEN 1 ELSE hits+1 END,
 expires=excluded.expires RETURNING bucket`,
    ...limits.flat(),
    time,
    time,
  ).all();
  if (!result.results.length) {
    const until = await sql(
      env,
      `WITH limits(bucket,cap,expires) AS (VALUES ${values})
 SELECT MAX(q.expires) AS until FROM quotas q LEFT JOIN limits a ON q.bucket=a.bucket
 WHERE q.expires>? AND (q.bucket='pause' OR q.hits>=a.cap)`,
      ...limits.flat(),
      time,
    ).first<number>("until");
    throw new Notice(
      `Strava request limit. Try again <t:${until ?? time + 60}:R>.`,
    );
  }
}
export async function rateHeaders(env: Env, r: Response) {
  const time = now();
  const changes: D1PreparedStatement[] = [];
  let until = 0;
  for (const kind of ["all", "read"] as const) {
    const name = kind === "all" ? "x-ratelimit" : "x-readratelimit";
    const limit = r.headers
      .get(name + "-limit")
      ?.split(",")
      .map(Number);
    const usage = r.headers
      .get(name + "-usage")
      ?.split(",")
      .map(Number);
    if (!usage) continue;
    for (const [i, cap] of caps[kind].entries()) {
      if (!Number.isInteger(usage[i]) || usage[i] < 0) continue;
      const hits = usage[i] + Math.max(0, cap - (limit?.[i] || cap));
      const expires = reset(time, i);
      if (hits >= cap) until = Math.max(until, expires);
      if (hits > 0)
        changes.push(
          sql(
            env,
            `INSERT INTO quotas VALUES(?,?,?) ON CONFLICT(bucket)
 DO UPDATE SET hits=CASE WHEN quotas.expires<excluded.expires THEN excluded.hits ELSE max(quotas.hits,excluded.hits) END,
 expires=excluded.expires WHERE quotas.expires<=excluded.expires`,
            kind + keys[i],
            hits,
            expires,
          ),
        );
    }
  }
  if (r.status === 429) {
    const known = until > 0;
    const retry = Number(r.headers.get("retry-after"));
    until = Math.max(
      until,
      Number.isFinite(retry) && retry > 0
        ? time + Math.ceil(retry)
        : reset(time, 0),
    );
    if (!known || retry > 0)
      changes.push(
        sql(
          env,
          "INSERT INTO quotas VALUES('pause',0,?) ON CONFLICT(bucket) DO UPDATE SET expires=max(expires,excluded.expires)",
          until,
        ),
      );
  }
  if (changes.length) await env.DB.batch(changes);
  return until;
}
