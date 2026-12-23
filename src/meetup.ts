import { button, card, safe, start, type Args } from "./cards.ts";
import { Notice, now, sql, validId } from "./core.ts";

type Event = {
  id: string;
  host: string;
  title: string;
  place: string;
  starts: number;
};
export async function meetup(env: Env, uid: string, action: string, o: Args) {
  const id = validId(o.id);
  if (action === "meetup") {
    const starts = start(o.start);
    if (starts <= now() || starts > now() + 90 * 86400)
      throw new Notice("Choose a future time within 90 days.");
    await env.DB.batch([
      sql(
        env,
        "INSERT INTO meetups VALUES (?,?,?,?,?)",
        id,
        uid,
        o.title,
        o.place,
        starts,
      ),
      sql(env, "INSERT INTO guests VALUES (?,?)", id, uid),
    ]);
  }
  const event = await sql(
    env,
    "SELECT * FROM meetups WHERE id=?",
    id,
  ).first<Event>();
  if (!event || event.starts <= now())
    throw new Notice("This invite has closed.");
  if (action === "cancel") {
    if (event.host !== uid)
      throw new Notice("Only the host can cancel this event.");
    await sql(env, "DELETE FROM meetups WHERE id=?", id).run();
    return card("Event canceled", safe(event.title));
  }
  if (action === "join")
    await sql(env, "INSERT OR IGNORE INTO guests VALUES (?,?)", id, uid).run();
  if (action === "leave")
    await sql(env, "DELETE FROM guests WHERE event=? AND uid=?", id, uid).run();
  const count = await sql(
    env,
    "SELECT COUNT(*) AS n FROM guests WHERE event=?",
    id,
  ).first<number>("n");
  const attendees = await sql(
    env,
    "SELECT uid FROM guests WHERE event=? ORDER BY rowid LIMIT 20",
    id,
  ).all<{ uid: string }>();
  return card(
    safe(event.title),
    `<t:${event.starts}:F>   ·   <t:${event.starts}:R>\n${safe(event.place)}   ·   Host <@${event.host}>\n\n**${count} confirmed**\n${attendees.results.map((g) => "<@" + g.uid + ">").join(" ")}${(count ?? 0) > 20 ? " …" : ""}`,
    [
      button("Join", "join:" + id, 3),
      button("Leave", "leave:" + id),
      button("Refresh", "refresh:" + id),
      button("Cancel event", "cancel:" + id, 4),
    ],
  );
}
