const choice = (name: string) => ({ name, value: name });
const str = (
  name: string,
  description: string,
  required = false,
  choices?: string[],
  max_length = 100,
) => ({
  type: 3,
  name,
  description,
  required,
  ...(choices ? { choices: choices.map(choice) } : {}),
  max_length,
});
const int = (
  name: string,
  description: string,
  min_value: number,
  max_value: number,
  required = false,
) => ({ type: 4, name, description, min_value, max_value, required });
const id = str("id", "Numeric ID from the Strava URL", true, undefined, 20);
const page = int("page", "Page number", 1, 100);
const confirm = {
  type: 5,
  name: "confirm",
  description: "Select True to apply this change",
  required: true,
};
const name = str("name", "Activity name", true);
const sport = str("sport", "Sport type", true, [
  "Run",
  "TrailRun",
  "Ride",
  "MountainBikeRide",
  "GravelRide",
  "VirtualRide",
  "Swim",
  "Walk",
  "Hike",
  "Workout",
  "WeightTraining",
  "Yoga",
  "Rowing",
  "Kayaking",
  "AlpineSki",
  "Snowboard",
  "Tennis",
  "Soccer",
  "Golf",
  "Pickleball",
  "Crossfit",
  "Surfing",
  "RockClimbing",
  "Elliptical",
  "Pilates",
]);
const date = str(
  "start",
  "Start date and time with UTC offset. Example 2027-01-15T08:00+08:00",
  true,
  undefined,
  25,
);
export const channelCommands = new Set([
  "recent",
  "activity",
  "laps",
  "splits",
]);
const privateOption = {
  type: 5,
  name: "private",
  description:
    "Select True for a private result. By default, a server channel receives the public activity link.",
  required: false,
};
const cmd = (name: string, description: string, ...options: object[]) => ({
  type: 1,
  name,
  description,
  options: channelCommands.has(name) ? [...options, privateOption] : options,
});
// Discord allows 25 options per command or group. Checked 2026-12-23.
export const commands = [
  cmd("help", "Show the command guide and privacy controls"),
  cmd(
    "connect",
    "Link your Strava account or change permissions",
    str(
      "access",
      "Default access is basic. Edit and full permit changes.",
      false,
      ["basic", "private", "edit", "full"],
    ),
  ),
  cmd("status", "Check your connection and permissions"),
  cmd(
    "disconnect",
    "Revoke access and delete your account data, meetups and RSVPs",
    confirm,
  ),
  cmd(
    "units",
    "Set distance, speed and elevation units",
    str("system", "Unit system", true, ["metric", "imperial"]),
  ),
  cmd("profile", "View your athlete profile and equipment"),
  cmd(
    "stats",
    "View recent, year and lifetime totals from Strava",
    str("sport", "Choose a sport", false, ["run", "ride", "swim"]),
  ),
  cmd(
    "recent",
    "Share the latest public link on this page with the channel. Select private for the full list.",
    page,
    str("before", "Only show activities before this UTC date (YYYY-MM-DD)"),
  ),
  cmd(
    "activity",
    "Share the public activity link with this channel. Select private for personal details.",
    id,
  ),
  cmd(
    "laps",
    "Share the public activity link with this channel. Open laps privately.",
    id,
    page,
  ),
  cmd(
    "splits",
    "Share the public activity link with this channel. Open splits privately.",
    id,
    page,
  ),
  cmd("zones", "View time in each activity zone", id),
  cmd(
    "stream",
    "Plot a sensor trace over the activity",
    id,
    str("sensor", "Choose a trace", true, [
      "altitude",
      "heartrate",
      "watts",
      "cadence",
      "temp",
      "velocity_smooth",
    ]),
  ),
  cmd(
    "gear",
    "View your shoes and bikes, or inspect one item",
    str("id", "Equipment ID from your list"),
  ),
  cmd("clubs", "View your club memberships", page),
  cmd("routes", "Browse your routes", page),
  cmd("route", "View a route and its estimated duration", id),
  cmd("segments", "Browse your starred segments", page),
  cmd("segment", "View a segment and its grade", id),
  cmd("efforts", "View your segment efforts", id, page),
  cmd(
    "star",
    "Add or remove a segment star",
    id,
    str("action", "Change your list", true, ["add", "remove"]),
    confirm,
  ),
  cmd(
    "log",
    "Create a manual activity with Only Me visibility",
    name,
    sport,
    date,
    int("minutes", "Elapsed minutes", 1, 10080, true),
    confirm,
    {
      type: 10,
      name: "distance",
      description: "Distance in your preferred units (km or mi)",
      min_value: 0,
      max_value: 2000,
    },
  ),
  cmd(
    "edit",
    "Rename your activity or restrict its visibility",
    id,
    confirm,
    str("name", "New name"),
    str("visibility", "Restrict who can see the activity", false, [
      "followers_only",
      "only_me",
    ]),
  ),
  cmd(
    "upload",
    "Send a file via Discord to Strava with Only Me visibility",
    {
      type: 11,
      name: "file",
      description:
        "FIT, GPX or TCX up to 5 MiB. Discord also receives this file.",
      required: true,
    },
    confirm,
  ),
  cmd(
    "meetup",
    "Publish a group invite to this channel. All members can see the details.",
    str("title", "Public event title", true),
    str("place", "Public meeting point", true),
    date,
  ),
];
export const command = {
  name: "pace",
  type: 1,
  description:
    "Share activity links, view private records and plan group meetups",
  options: commands,
};
