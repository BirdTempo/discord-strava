import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { now, random } from "../src/core.ts";
import { begin, authorize, callback, account } from "../src/account.ts";

// Use the real migrations, constraints and SQL. Emulate only the D1 result format.
function database() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  function prepare(sql, params = []) {
    const statement = db.prepare(sql);
    return {
      bind(...values) {
        return prepare(sql, values);
      },
      async first(key) {
        const row = statement.get(...params);
        return (key ? row?.[key] : row) ?? null;
      },
      async run() {
        return { meta: statement.run(...params) };
      },
      async all() {
        return { results: statement.all(...params) };
      },
    };
  }
  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const result = [];
        for (const s of statements) result.push(await s.run());
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
export function env() {
  return {
    DB: database(),
    PUBLIC_URL: "https://example.test",
    FITNESS_API: "https://www.strava.com/api/v3",
    VAULT_KEY: random(),
    HOOK_KEY: random(),
    DISCORD_APPLICATION_ID: "100",
    DISCORD_PUBLIC_KEY: random(),
    STRAVA_CLIENT_ID: "200",
    STRAVA_CLIENT_SECRET: random(),
  };
}
export function intercept(t, api) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: String(url), ...options });
    return api(String(url), options);
  });
  return calls;
}
export const grant = (athlete = 23, lifetime = 3600) =>
  Response.json({
    athlete: { id: athlete },
    expires_at: now() + lifetime,
    access_token: "access-value",
    refresh_token: "refresh-value",
  });
export async function flow(e, uid = "9", level = "basic") {
  const { pin, url } = await begin(e, uid, level);
  const form = new URL(url).searchParams;
  form.set("pin", pin);
  const r = await authorize(
    e,
    new Request(e.PUBLIC_URL + "/connect", {
      method: "POST",
      body: form,
      headers: { Origin: e.PUBLIC_URL },
    }),
  );
  const params = new URL(r.headers.get("Location")).searchParams;
  const query = new URLSearchParams({
    state: params.get("state"),
    code: "grant",
    scope: params.get("scope"),
  });
  return new Request(e.PUBLIC_URL + "/oauth/callback?" + query, {
    headers: { cookie: r.headers.get("set-cookie").split(";")[0] },
  });
}
export async function linked(e, level = "basic") {
  await callback(e, await flow(e, "9", level));
  return account(e, "9");
}

// Each resource includes a random authorization version. The cache persists across requests.
const entries = new Map();
globalThis.caches = {
  async open() {
    return {
      async match(req) {
        return entries.get(req.url)?.clone();
      },
      async put(req, res) {
        entries.set(req.url, res);
      },
      async delete(req) {
        return entries.delete(req.url);
      },
    };
  },
};
