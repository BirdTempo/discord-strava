import { Notice, validId } from "./core.ts";
import type { Item } from "./fitness.ts";

export type Reply = ReturnType<typeof card> & {
  content?: string;
  route?: { image: Blob; label: string; lines: string[] };
};
export type Args = Record<string, string>;
export function safe(value: unknown, max = 90) {
  return (
    String(value ?? "")
      .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
      .replace(/([\\*_~|<>@\x60\[\]()])/g, "\\$1")
      .slice(0, max)
      .trim() || "—"
  );
}
export const button = (label: string, custom_id: string, style = 2) => ({
  type: 2,
  label,
  custom_id,
  style,
});
export const activityUrl = (id: string) =>
  "https://www.strava.com/activities/" + validId(id);
export const getLinkButton = (uid: string, id: string, label = "Get link") =>
  button(label, "activity-link:" + validId(uid) + ":" + validId(id));
export const link = (label: string, url: string) => ({
  type: 2,
  style: 5,
  label,
  url,
});
type Button = ReturnType<typeof button> | ReturnType<typeof link>;
export function card(
  title: string,
  description: string,
  buttons: Button[] = [],
  source?: string,
) {
  if (source)
    buttons = [
      ...buttons,
      link("View on Strava", "https://www.strava.com/" + source),
    ];
  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: title.slice(0, 256),
        description: description.slice(0, 4000) || "No results.",
        color: 0x3ac9ad,
        footer: {
          text: source ? "Pacebird   /   Strava" : "Pacebird   /   BirdTempo",
        },
      },
    ],
    components: buttons.length ? [{ type: 1, components: buttons }] : [],
  };
}
export function pages(
  cmd: string,
  page: number,
  more: boolean,
  id = "",
  before = "",
) {
  const buttons: Button[] = [];
  const target = (n: number) => [cmd, id, n, before].join(":");
  if (page > 1) buttons.push(button("Previous", target(page - 1)));
  if (more && page < 100) buttons.push(button("Next", target(page + 1), 1));
  return buttons;
}
export function duration(n: number) {
  if (!Number.isFinite(n) || n < 0) return "—";
  const s = Math.round(n),
    m = Math.floor(s / 60);
  return (
    (m >= 60 ? Math.floor(m / 60) + ":" : "") +
    String(m % 60).padStart(2, "0") +
    ":" +
    String(s % 60).padStart(2, "0")
  );
}
export function format(imperial: boolean) {
  const scale = imperial ? 1609.344 : 1000;
  const unit = imperial ? "mi" : "km";
  function distance(n: number) {
    return Number.isFinite(n) ? (n / scale).toFixed(2) + " " + unit : "—";
  }
  function elevation(n: number) {
    return Number.isFinite(n)
      ? Math.round(n * (imperial ? 3.28084 : 1)) + (imperial ? " ft" : " m")
      : "—";
  }
  function speed(n: number) {
    return n > 0
      ? ((n * 3600) / scale).toFixed(1) + (imperial ? " mph" : " km/h")
      : "—";
  }
  function pace(n: number, sport: string) {
    if (!(n > 0)) return "—";
    if (/run|walk|hike/i.test(sport)) return duration(scale / n) + " /" + unit;
    if (/swim/i.test(sport))
      return (
        duration((imperial ? 91.44 : 100) / n) +
        (imperial ? " /100 yd" : " /100 m")
      );
    return speed(n);
  }
  return { distance, elevation, speed, pace, scale, unit };
}
export function dateStamp(s: string) {
  const n = Math.floor(Date.parse(s) / 1000);
  return Number.isFinite(n) ? `<t:${n}:d>` : "—";
}
export function activity(
  a: Item,
  units: ReturnType<typeof format>,
  uid: string,
) {
  const id = validId(a.id),
    sport = a.sport_type || a.type;
  const result = card(
    safe(a.name),
    [
      `**${safe(sport)}**  ·  ${dateStamp(a.start_date)}  ·  \`${id}\``,
      "",
      `**${units.distance(a.distance)}**   ·   ${duration(a.moving_time)} in motion   ·   ${units.pace(a.average_speed, sport)}`,
      `Ascent **${units.elevation(a.total_elevation_gain)}**   ·   Elapsed **${duration(a.elapsed_time)}**`,
      a.average_heartrate
        ? `Heart rate **${Math.round(a.average_heartrate)} bpm**`
        : "",
      a.average_watts ? `Power **${Math.round(a.average_watts)} W**` : "",
      a.gear ? "Gear   " + safe(a.gear.name) : "",
      a.device_name ? "Device   " + safe(a.device_name) : "",
    ]
      .filter(Boolean)
      .join("\n"),
    [getLinkButton(uid, id)],
    "activities/" + id,
  );
  result.components.unshift({
    type: 1,
    components: [
      button("Splits", "splits:" + id),
      button("Laps", "laps:" + id),
      button("Zones", "zones:" + id),
      button("Elevation", "stream:" + id),
    ],
  });
  return result;
}
export function plot(values: number[]) {
  if (!values?.length || !values.every(Number.isFinite))
    throw new Notice("No trace for this sensor.");
  // Sample by index. Keep the endpoints and avoid a divide by zero on a flat trace.
  const n = Math.min(32, values.length);
  const points = Array.from(
    { length: n },
    (_, i) =>
      values[Math.round((i * (values.length - 1)) / Math.max(1, n - 1))],
  );
  const low = Math.min(...points),
    high = Math.max(...points);
  return points
    .map((v) => "▁▂▃▄▅▆▇█"[Math.round((7 * (v - low)) / (high - low || 1))])
    .join("");
}
export function start(s: string) {
  const match =
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      s,
    );
  if (
    !match ||
    !Number.isFinite(Date.parse(s)) ||
    new Date(match[1]).toISOString().slice(0, 10) !== match[1]
  )
    throw new Notice(
      "Use a date with a UTC offset. Example `2027-01-15T08:00+08:00`.",
    );
  return Math.floor(Date.parse(s) / 1000);
}
