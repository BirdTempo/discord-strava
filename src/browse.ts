import { routeMap } from "./map.ts";
import { type Account } from "./account.ts";
import {
  activity,
  activityUrl,
  button,
  card,
  dateStamp,
  duration,
  format,
  getLinkButton,
  pages,
  plot,
  safe,
  type Args,
  type Reply,
} from "./cards.ts";
import { Notice, validId } from "./core.ts";
import {
  fitness,
  isPublicActivity,
  type Item,
  type Distribution,
  type Series,
} from "./fitness.ts";

function own(item: Item, a: Account) {
  if (validId(item.athlete?.id) !== a.athlete)
    throw new Notice("Only your own records are available.");
  return item;
}
const lists: Record<string, string> = {
  recent: "/athlete/activities",
  clubs: "/athlete/clubs",
  segments: "/segments/starred",
};
function listQuery(page: number, before?: string) {
  const query = new URLSearchParams({ page: String(page), per_page: "5" });
  if (before) {
    if (
      !/^\d{4}-\d\d-\d\d$/.test(before) ||
      !Number.isFinite(Date.parse(before)) ||
      new Date(before).toISOString().slice(0, 10) !== before
    )
      throw new Notice("Use YYYY-MM-DD for the date.");
    query.set("before", String(Date.parse(before) / 1000));
  }
  return query;
}

// Build public replies separately. Never forward a private card, its buttons or its map.
export async function channelView(
  env: Env,
  a: Account,
  cmd: string,
  o: Args,
): Promise<Reply> {
  const get = fitness(env, a);
  const page = Number(o.page || 1);
  let id: string;
  if (cmd === "recent") {
    const items = await get<Item[]>(
      lists.recent + "?" + listQuery(page, o.before),
    );
    const item = items.find((entry) => isPublicActivity(entry, a));
    if (!item) return noChannelResult();
    id = validId(item.id);
  } else {
    id = validId(o.id);
    const item = await get("/activities/" + id);
    if (!isPublicActivity(item, a) || String(item.id) !== id)
      return noChannelResult();
  }
  const action = [
    "personal",
    a.uid,
    cmd,
    cmd === "recent" ? "" : id,
    page,
    o.before ?? "",
  ].join(":");
  return {
    content: activityUrl(id),
    allowed_mentions: { parse: [] },
    embeds: [],
    components: [{ type: 1, components: [button("Open privately", action)] }],
  };
}

export function noChannelResult(): Reply {
  return {
    content:
      "No public activity link available. Run the command with `private:True` to check your results.",
    allowed_mentions: { parse: [] },
    embeds: [],
    components: [],
  };
}

export async function browse(
  env: Env,
  a: Account,
  cmd: string,
  o: Args,
): Promise<Reply> {
  const get = fitness(env, a);
  const units = format(a.units === "imperial");
  const { distance, elevation, pace } = units;
  const profile = "athletes/" + a.athlete;
  const page = Number(o.page || 1);
  const id = o.id && cmd !== "gear" ? validId(o.id) : "";
  if (cmd === "profile" || cmd === "gear") {
    const p = await get("/athlete");
    const equipment = [...(p.bikes ?? []), ...(p.shoes ?? [])];
    if (o.id) {
      if (
        !/^[bg]\d+$/.test(o.id) ||
        !equipment.some((g) => String(g.id) === o.id)
      )
        throw new Notice("Use the equipment ID from `/pace gear`.");
      const item = await get("/gear/" + o.id);
      return card(
        safe(item.name),
        distance(item.distance) + "  ·  " + safe(item.description, 360),
        [],
        "settings/gear",
      );
    }
    const gear = equipment.map(
      (g) =>
        `**${safe(g.name)}**  ·  ${distance(g.distance)}  ·  \`${safe(g.id)}\``,
    );
    const bio = [p.city, p.country]
      .filter(Boolean)
      .map((x) => safe(x))
      .join(", ");
    return card(
      cmd === "gear"
        ? "Your equipment"
        : safe([p.firstname, p.lastname].filter(Boolean).join(" ")),
      [
        cmd === "profile" ? bio : "",
        ...(gear.length ? gear : ["No equipment. Check profile access."]),
      ]
        .filter(Boolean)
        .join("\n"),
      [button("Totals", "stats"), button("Routes", "routes")],
      profile,
    );
  }
  if (cmd === "stats") {
    const sport = o.sport || "run";
    const stats = await get<Record<string, Item>>("/" + profile + "/stats");
    const lines = ["recent", "ytd", "all"].map((key, i) => {
      const t = stats[key + "_" + sport + "_totals"];
      if (!t) return "No totals for this period.";
      return `**${["Recent", "Year to date", "Lifetime"][i]}**   ·   ${t.count} activities\n${distance(t.distance)}   /   ${duration(t.moving_time)}   /   ↑ ${elevation(t.elevation_gain)}`;
    });
    return card(
      "Your " + sport + " totals",
      lines.join("\n\n"),
      ["run", "ride", "swim"].map((s) =>
        button(s, "stats:" + s, sport === s ? 1 : 2),
      ),
      profile,
    );
  }
  if (cmd in lists || cmd === "routes" || cmd === "efforts") {
    const query = listQuery(page, o.before);
    if (cmd === "efforts") {
      query.delete("page");
      query.set("per_page", "50");
      query.set("segment_id", id);
    }
    const path =
      cmd === "routes"
        ? "/" + profile + "/routes"
        : cmd === "efforts"
          ? "/segment_efforts"
          : lists[cmd];
    const records = await get<Item[]>(path + "?" + query);
    const items =
      cmd === "efforts" ? records.slice((page - 1) * 5, page * 5) : records;
    if (cmd === "recent") for (const item of items) own(item, a);
    const lines = items.map((item) => {
      const key = validId(item.id);
      const row = `**${safe(item.name)}**   \`${key}\``;
      if (cmd === "clubs") return row;
      if (cmd === "segments")
        return (
          row +
          "\n" +
          distance(item.distance) +
          "   ·   " +
          item.average_grade +
          "%"
        );
      if (cmd === "routes")
        return (
          row +
          "\n" +
          distance(item.distance) +
          "   ·   ↑ " +
          elevation(item.elevation_gain)
        );
      return (
        row +
        "\n" +
        dateStamp(item.start_date) +
        "   ·   " +
        distance(item.distance) +
        "   ·   " +
        duration(item.moving_time)
      );
    });
    const nav = pages(
      cmd,
      page,
      cmd === "efforts" ? records.length > page * 5 : items.length === 5,
      id,
      o.before,
    );
    const target = (
      { recent: "activity", routes: "route", segments: "segment" } as Record<
        string,
        string
      >
    )[cmd];
    const detail = target
      ? items.map((item, i) =>
          button(
            "Open " + (i + 1),
            target + ":" + validId(item.id),
            i === 0 ? 1 : 2,
          ),
        )
      : [];
    const result = card(
      (
        {
          recent: "Activities",
          clubs: "Your clubs",
          routes: "Your routes",
          efforts: "Your efforts",
          segments: "Starred segments",
        } as Record<string, string>
      )[cmd] +
        "   /   " +
        page,
      lines
        .map((line, i) => (detail.length ? i + 1 + ". " + line : line))
        .join("\n\n") || "No more results.",
      nav,
      cmd === "efforts"
        ? "segments/" + id
        : cmd === "recent" && items.length
          ? "activities/" + validId(items[0].id)
          : profile,
    );
    if (cmd === "recent" && items.length)
      result.components[0].components.push(
        getLinkButton(a.uid, validId(items[0].id), "Get link for #1"),
      );
    if (detail.length)
      result.components.unshift({ type: 1, components: detail });
    if (cmd === "recent" && items[0]?.map?.summary_polyline) {
      try {
        const map = await routeMap(items[0], a.units === "imperial");
        if (map) return { ...result, route: { ...map, lines } };
      } catch {
        console.warn({ event: "map_unavailable" });
      }
    }
    return result;
  }
  if (cmd === "segment" || cmd === "route") {
    const path = cmd + "s/" + id;
    const item = await get("/" + path);
    if (cmd === "route") own(item, a);
    return card(
      safe(item.name),
      cmd === "segment"
        ? `${distance(item.distance)}   ·   Grade ${item.average_grade}%   ·   ↑ ${elevation(item.total_elevation_gap)}`
        : `${distance(item.distance)}   ·   ↑ ${elevation(item.elevation_gain)}   ·   Estimate ${duration(item.estimated_moving_time)}`,
      cmd === "segment" ? [button("My efforts", "efforts:" + id)] : [],
      path,
    );
  }
  const path = "activities/" + validId(id);
  const item = own(await get("/" + path), a);
  const back = button("Activity", "activity:" + id);
  if (cmd === "activity") return activity(item, units, a.uid);
  if (cmd === "laps" || cmd === "splits") {
    const rows =
      cmd === "laps"
        ? (item.laps ?? (await get<Item[]>("/" + path + "/laps")))
        : a.units === "imperial"
          ? item.splits_standard
          : item.splits_metric;
    const lines = rows
      ?.slice((page - 1) * 10, page * 10)
      .map(
        (r, i) =>
          `**${(page - 1) * 10 + i + 1}**   ${distance(r.distance)}   ·   ${duration(r.moving_time)}   ·   ${pace(r.average_speed, item.sport_type || item.type)}   ·   ${elevation(r.elevation_difference ?? r.total_elevation_gain)}`,
      );
    return card(
      safe(item.name) + "   /   " + cmd,
      lines?.join("\n") || "No data for this page.",
      [back, ...pages(cmd, page, rows?.length > page * 10, id)],
      path,
    );
  }
  if (cmd === "zones") {
    const zones = await get<Distribution[]>("/" + path + "/zones");
    return card(
      safe(item.name) + "   /   Zones",
      zones
        .map(
          (z) =>
            "**" +
            safe(z.type) +
            "**\n" +
            z.distribution_buckets
              .map(
                (b, i) =>
                  `Z${i + 1}   ${b.min}–${b.max < 0 ? "∞" : b.max}   ·   ${duration(b.time)}`,
              )
              .join("\n"),
        )
        .join("\n\n"),
      [back],
      path,
    );
  }
  if (cmd === "stream") {
    const sensor = o.sensor || "altitude";
    const series = await get<Series>(
      "/" +
        path +
        "/streams?keys=" +
        encodeURIComponent(sensor) +
        "&key_by_type=true",
    );
    const values = series[sensor]?.data;
    const trace = plot(values);
    const label = (n: number) =>
      sensor === "altitude"
        ? elevation(n)
        : sensor === "velocity_smooth"
          ? units.speed(n)
          : n +
            " " +
            (
              {
                watts: "W",
                heartrate: "bpm",
                temp: "°C",
                cadence: "rpm",
              } as Record<string, string>
            )[sensor];
    return card(
      safe(item.name) + "   /   " + sensor,
      `\`${trace}\`\nStart **${label(values[0])}**   ·   End **${label(values[values.length - 1])}**\n${values.length} samples. Read from left to right.`,
      [back],
      path,
    );
  }
  throw new Notice("Use `/pace help` for commands.");
}
