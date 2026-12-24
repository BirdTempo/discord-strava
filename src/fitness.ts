import { cached, invalidate } from "./cache.ts";
import { budget, rateHeaders } from "./quota.ts";
import { Notice, decode, read } from "./core.ts";
import { type Account, token, reconnect } from "./account.ts";

export type Item = {
  id: string | number;
  name: string;
  visibility?: string;
  private?: boolean;
  athlete?: { id: string | number };
  map?: { summary_polyline?: string | null };
  sport_type: string;
  type: string;
  distance: number;
  moving_time: number;
  elapsed_time: number;
  total_elevation_gain: number;
  average_speed: number;
  start_date: string;
  average_heartrate: number;
  average_watts: number;
  device_name: string;
  gear?: Item;
  laps?: Item[];
  splits_metric: Item[];
  splits_standard: Item[];
  elevation_difference: number;
  bikes: Item[];
  shoes: Item[];
  firstname: string;
  lastname: string;
  city: string;
  country: string;
  elevation_gain: number;
  estimated_moving_time: number;
  average_grade: number;
  activity_type: string;
  total_elevation_gap: number;
  count: number;
  member_count: number;
  description: string;
};
export function isPublicActivity(item: Item, account: Account) {
  return (
    item.visibility === "everyone" &&
    item.private !== true &&
    String(item.athlete?.id) === account.athlete
  );
}
export type Distribution = {
  type: string;
  distribution_buckets: { min: number; max: number; time: number }[];
};
export type Series = Record<string, { data: number[] }>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export function fitness(env: Env, a: Account) {
  return async function request<T = Item>(
    path: string,
    method = "GET",
    body?: BodyInit,
  ): Promise<T> {
    if (method === "GET")
      return cached(env, a, path, () => requestApi<T>(path));
    try {
      return await requestApi<T>(path, method, body);
    } finally {
      await invalidate(env, a);
    }
  };
  async function requestApi<T>(
    path: string,
    method = "GET",
    body?: BodyInit,
  ): Promise<T> {
    let access = await token(env, a);
    const writable = method !== "GET";
    for (let attempt = 0; ; attempt++) {
      await budget(
        env,
        method === "POST" && ["/activities", "/uploads"].includes(path),
      );
      let r: Response;
      try {
        r = await fetch(env.FITNESS_API + path, {
          method,
          body,
          redirect: "error",
          signal: AbortSignal.timeout(4700),
          headers: {
            Authorization: "Bearer " + access,
            ...(typeof body === "string"
              ? { "Content-Type": "application/json" }
              : {}),
          },
        });
      } catch {
        if (!writable && !attempt) {
          await wait(180);
          continue;
        }
        throw new Notice(
          writable
            ? "No confirmation from Strava. Check Strava before you try again."
            : "Strava did not respond. Try again.",
        );
      }
      const until = await rateHeaders(env, r);
      if (r.ok) return decode(await read(r, 3_000_000)) as T;
      await r.body?.cancel();
      if (!writable && [401, 403, 404].includes(r.status))
        await invalidate(env, a);
      if (!writable && !attempt) {
        if (r.status === 401) {
          access = await token(env, a, true);
          continue;
        }
        if (r.status >= 500) {
          await wait(220);
          continue;
        }
      }
      switch (r.status) {
        case 401:
          throw new Notice(reconnect);
        case 403:
          throw new Notice(
            "Strava denied access. Check your permissions and subscription.",
          );
        case 404:
          throw new Notice(
            "No result. Check the ID and your privacy permissions.",
          );
        case 429:
          throw new Notice(`Strava request limit. Try again <t:${until}:R>.`);
        case 400:
        case 422:
          throw new Notice(
            "Strava rejected this request. Check the values and permissions.",
          );
        default:
          throw new Notice(
            writable
              ? "Check Strava before you retry this change."
              : "Strava is unavailable. Try again later.",
          );
      }
    }
  }
}
