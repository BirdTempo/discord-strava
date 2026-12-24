import { alertControls, setAlerts } from "./alerts.ts";
import { upload } from "./upload.ts";
import { account, begin, disconnect, reconnect } from "./account.ts";
import { browse, channelView } from "./browse.ts";
import { button, card, link, start, format, type Args } from "./cards.ts";
import { channelCommands, commands } from "./catalog.ts";
import { digest, Notice, now, reserve, sql, validId } from "./core.ts";
import { fitness } from "./fitness.ts";
import { meetup } from "./meetup.ts";

export const groupActions = ["join", "leave", "cancel", "refresh"];
export async function executeChannel(
  env: Env,
  uid: string,
  cmd: string,
  o: Args,
) {
  if (!channelCommands.has(cmd)) throw new Notice("Use a private command.");
  const a = await account(env, uid);
  if (!a) throw new Notice(reconnect);
  await reserve(env, "user:" + uid, 60, 12);
  return channelView(env, a, cmd, o);
}

export async function execute(env: Env, uid: string, cmd: string, o: Args) {
  if (cmd === "help")
    return card(
      "Pacebird   /   Command guide",
      [
        "**Start here**   `/pace connect`  ·  `status`  ·  `units`  ·  `disconnect`",
        "**My account**   `profile`  ·  `stats`  ·  `gear`  ·  `clubs`",
        "**Activities**   `recent`  ·  `activity`  ·  `laps`  ·  `splits`  ·  `zones`  ·  `stream`",
        "**Explore**   `routes`  ·  `route`  ·  `segments`  ·  `segment`  ·  `efforts`",
        "**Changes**   `log`  ·  `upload`  ·  `edit`  ·  `star`  ·  Select edit access first.",
        "**Channel posts**   `/pace meetup` publishes your invite. In a server, `recent`, `activity`, `laps` and `splits` post a public activity link. Discord can show a preview.",
        "Use `/pace status` to manage private alerts and automatic posts. Use `/pace recent private:True` to see the list and map privately.",
      ].join("\n\n"),
      [
        link("Guide", env.PUBLIC_URL + "/#commands"),
        link("Privacy", env.PUBLIC_URL + "/privacy"),
      ],
    );
  if (
    ["disconnect", "upload", "log", "edit", "star"].includes(cmd) &&
    o.confirm !== "true"
  )
    throw new Notice("No change. Select True to confirm.");
  if (cmd === "disconnect")
    return card("Account deletion", await disconnect(env, uid));
  if (groupActions.includes(cmd) || cmd === "meetup")
    return meetup(env, uid, cmd, o);
  if (
    cmd !== "alerts" &&
    cmd !== "upload-status" &&
    !commands.some((c) => c.name === cmd)
  )
    throw new Notice("Use `/pace help` for commands.");
  if (cmd === "connect") {
    await reserve(env, "connect:" + (await digest(uid)), 600, 6);
    const { url, pin } = await begin(env, uid, o.access || "basic");
    return card(
      "Link your account",
      `Enter **\`${pin}\`** in your browser within 10 minutes. Keep the link and code private.\n\nOnly use a code from your own Discord command. Review the permissions before you approve.`,
      [link("Continue", url), link("Privacy", env.PUBLIC_URL + "/privacy")],
    );
  }
  const a = await account(env, uid);
  if (!a) throw new Notice(reconnect);
  if (cmd === "alerts") return setAlerts(env, uid, o.id);
  if (cmd === "status") {
    const { state, control } = await alertControls(env, uid);
    return card(
      "Connected",
      `Athlete ${a.athlete}   ·   ${a.units}\nPrivate alerts   ${state}\nPermissions   \`${a.scopes}\`\nUse \`/pace disconnect\` to revoke access and delete your data.`,
      [
        button("Recent activities", "recent", 1),
        control,
        link("Privacy", env.PUBLIC_URL + "/privacy"),
      ],
      "settings/apps",
    );
  }
  if (cmd === "units") {
    if (!["metric", "imperial"].includes(o.system))
      throw new Notice("Choose metric or imperial.");
    await sql(
      env,
      "UPDATE accounts SET units=? WHERE uid=?",
      o.system,
      uid,
    ).run();
    return card("Units", "Your preference is now " + o.system + ".");
  }
  await reserve(env, "user:" + uid, 60, 12);
  if (!["star", "edit", "log", "upload", "upload-status"].includes(cmd))
    return browse(env, a, cmd, o);
  const required = cmd === "star" ? "profile:write" : "activity:write";
  if (!a.scopes.split(",").includes(required))
    throw new Notice("Use `/pace connect access:edit` to allow changes.");
  const send = fitness(env, a);
  if (cmd === "upload" || cmd === "upload-status") return upload(send, o);
  if (cmd === "star") {
    const id = validId(o.id);
    await send(
      "/segments/" + id + "/starred",
      "PUT",
      new URLSearchParams({ starred: String(o.action === "add") }),
    );
    return card(
      "Segment list",
      o.action === "add" ? "Star added." : "Star removed.",
      [],
      "segments/" + id,
    );
  }
  if (cmd === "edit") {
    const id = validId(o.id);
    if (!o.name?.trim() && !o.visibility)
      throw new Notice("Choose a name or a visibility restriction.");
    const path = "/activities/" + id;
    const item = await send(path);
    if (validId(item.athlete?.id) !== a.athlete)
      throw new Notice("Choose one of your activities.");
    await send(
      path,
      "PUT",
      JSON.stringify({
        name: o.name?.trim() || undefined,
        visibility: o.visibility,
      }),
    );
    return card(
      "Activity update",
      "Strava accepted your change.",
      [],
      "activities/" + id,
    );
  }
  if (start(o.start) > now()) throw new Notice("Choose a past start time.");
  const body = new URLSearchParams({
    name: o.name,
    sport_type: o.sport,
    start_date_local: o.start,
    elapsed_time: String(Number(o.minutes) * 60),
    visibility: "only_me",
  });
  if (o.distance)
    body.set(
      "distance",
      String(
        Math.round(Number(o.distance) * format(a.units === "imperial").scale),
      ),
    );
  const created = await send("/activities", "POST", body);
  return card(
    "Manual activity",
    "Strava accepted your activity. Check its visibility on Strava.",
    [],
    "activities/" + validId(created.id),
  );
}
