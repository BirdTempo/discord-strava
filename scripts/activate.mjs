import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { command } from "../src/catalog.ts";
import { random, digest } from "../src/core.ts";

const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const host = config.vars.PUBLIC_URL;
const discord = "https://discord.com/api/v10/applications/";
const subscriptions = config.vars.FITNESS_API + "/push_subscriptions";
const path = ".env.keys";
const inputs = parseEnv(readFileSync(".dev.vars", "utf8"));
const required = [
  "DISCORD_APPLICATION_ID",
  "DISCORD_PUBLIC_KEY",
  "DISCORD_BOT_TOKEN",
  "STRAVA_CLIENT_ID",
  "STRAVA_CLIENT_SECRET",
];

function ensure(ok, message) {
  if (!ok) throw new Error(message);
}
async function api(name, url, body, auth = {}, method = body ? "POST" : "GET") {
  const form = body instanceof URLSearchParams;
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
    headers: {
      ...auth,
      ...(!form && body ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? body : JSON.stringify(body),
  }).catch(() => {
    throw Error(name + " failed. Check connectivity.");
  });
  ensure(
    response.ok,
    name +
      " failed with HTTP " +
      response.status +
      ". Check the app credentials, permissions and endpoint.",
  );
  return response.json();
}
function wrangler(args, input) {
  const result = spawnSync("node_modules/.bin/wrangler", args, {
    input,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  });
  ensure(
    result.status === 0,
    "Wrangler " +
      args.join(" ") +
      " failed. Check Cloudflare credentials and Worker access.",
  );
  return result.stdout;
}
async function main() {
  const missing = required.filter((key) => !inputs[key]?.trim());
  ensure(
    !missing.length,
    "Complete .dev.vars first. Missing " + missing.join(", "),
  );
  const {
    DISCORD_APPLICATION_ID: id,
    DISCORD_PUBLIC_KEY: key,
    DISCORD_BOT_TOKEN: bot,
    STRAVA_CLIENT_ID: client_id,
    STRAVA_CLIENT_SECRET: client_secret,
  } = inputs;
  ensure(
    /^\d{16,20}$/.test(id) &&
      /^[a-f0-9]{64}$/i.test(key) &&
      /^\d+$/.test(client_id),
    "Check the application ID, public key and client ID.",
  );
  const auth = { Authorization: "Bot " + bot };
  const app = await api("Discord identity", discord + "@me", undefined, auth);
  ensure(
    app.id === id && app.verify_key.toLowerCase() === key.toLowerCase(),
    "Discord credentials belong to different apps.",
  );
  ensure(
    !app.interactions_endpoint_url ||
      app.interactions_endpoint_url === host + "/discord",
    "This Discord app already has another endpoint. Use a dedicated app.",
  );
  const list = await api(
    "Strava subscription check",
    subscriptions + "?" + new URLSearchParams({ client_id, client_secret }),
  );
  ensure(Array.isArray(list), "Unexpected subscription response.");
  const remote = JSON.parse(wrangler(["secret", "list", "--format", "json"]));
  if (!existsSync(path)) {
    ensure(
      !remote.some((s) => ["HOOK_KEY", "VAULT_KEY"].includes(s.name)),
      "Restore .env.keys from backup. Do not replace the vault key.",
    );
    writeFileSync(
      path,
      JSON.stringify({ VAULT_KEY: random(), HOOK_KEY: random() }),
      { mode: 0o600, flag: "wx" },
    );
  }
  const { VAULT_KEY, HOOK_KEY } = JSON.parse(readFileSync(path, "utf8"));
  ensure(
    [VAULT_KEY, HOOK_KEY].every((k) => /^[a-f0-9]{64}$/.test(k)),
    "Restore the original keys from backup.",
  );
  const callback_url = host + "/hooks/" + (await digest(HOOK_KEY));
  ensure(
    list.every((s) => s.callback_url === callback_url),
    "Strava already has another callback. Use a dedicated app.",
  );
  const secrets = {
    DISCORD_APPLICATION_ID: id,
    DISCORD_PUBLIC_KEY: key,
    DISCORD_BOT_TOKEN: bot,
    STRAVA_CLIENT_ID: client_id,
    STRAVA_CLIENT_SECRET: client_secret,
    VAULT_KEY,
    HOOK_KEY,
  };
  wrangler(["secret", "bulk"], JSON.stringify(secrets));
  console.log("Worker secrets updated. Keep .env.keys in a secure backup.");
  for (let i = 0; i < 12; i++) {
    if ((await api("Health check", host + "/health")).configured) break;
    ensure(
      i !== 11,
      "Worker configuration has not propagated. Retry activation.",
    );
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  if (!list.length)
    await api(
      "Strava webhook",
      subscriptions,
      new URLSearchParams({
        client_id,
        client_secret,
        callback_url,
        verify_token: HOOK_KEY,
      }),
    );
  console.log("Strava webhook ready.");
  const updated = await api(
    "Discord endpoint",
    discord + "@me",
    { interactions_endpoint_url: host + "/discord" },
    auth,
    "PATCH",
  );
  ensure(
    updated.interactions_endpoint_url === host + "/discord",
    "Discord did not accept the endpoint.",
  );
  const registered = await api(
    "Discord command",
    discord + id + "/commands",
    command,
    auth,
  );
  ensure(
    registered.options?.length === command.options.length,
    "Discord command count mismatch.",
  );
  console.log(
    "Discord verified the endpoint and registered " +
      registered.options.length +
      " commands. Open " +
      host +
      "/install",
  );
}
main().catch((error) => {
  console.error(
    error instanceof SyntaxError
      ? "Invalid configuration or service response."
      : error.message,
  );
  process.exitCode = 1;
});
