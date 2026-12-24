import { retryAlerts } from "./alerts.ts";
import { authorize, callback, configured, hook } from "./account.ts";
import { clean, Notice } from "./core.ts";
import { interact } from "./chat.ts";
import { connect, home, mark, message, page, privacy } from "./site.ts";

async function route(req: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(req.url);
  const path = url.pathname;
  const get = req.method === "GET" || req.method === "HEAD";
  if (get && path === "/") return home(env);
  if (get && path === "/icon.svg")
    return new Response(mark, { headers: { "Content-Type": "image/svg+xml" } });
  if (get && path === "/privacy") return page("Privacy", privacy);
  if (get && path === "/terms")
    return message(
      "Terms of use",
      "Use only your own account. Review changes before you confirm them. Use public places for meetups. Follow the rules of your server. Discord and Strava provide separate services. Neither company sponsors Pacebird. Features depend on access and service availability. Contact BirdTempo for support.",
    );
  if (get && path === "/health") {
    await env.DB.prepare("SELECT uid FROM accounts LIMIT 0").all();
    return Response.json({ status: "ok", configured: configured(env) });
  }
  if (!configured(env))
    return new Response(null, {
      status: ["/discord", "/install", "/personal", "/connect"].includes(path)
        ? 503
        : 404,
    });
  if (get && (path === "/install" || path === "/personal"))
    return Response.redirect(
      "https://discord.com/oauth2/authorize?client_id=" +
        env.DISCORD_APPLICATION_ID +
        (path === "/personal"
          ? "&scope=applications.commands&integration_type=1"
          : "&scope=applications.commands%20bot&permissions=19456&integration_type=0"),
    );
  if (path === "/discord" && req.method === "POST")
    return interact(env, req, ctx);
  if (path.startsWith("/hooks/")) return hook(env, url, req, ctx);
  if (path === "/connect" && get) {
    if (!url.searchParams.get("state") || !url.searchParams.get("scope"))
      return message(
        "Start in Discord",
        "Use /pace connect in a direct message with Pacebird. Select Continue in the latest reply. The code requires that specific link.",
        400,
      );
    return connect(url.searchParams);
  }
  if (path === "/connect" && req.method === "POST") return authorize(env, req);
  if (path === "/oauth/callback" && req.method === "GET") {
    await callback(env, req);
    return message(
      "Account connected",
      "Return to Discord. Use /pace recent private:True to view your activities privately.",
    );
  }
  return new Response(null, { status: 404 });
}
export default {
  async fetch(req, env, ctx) {
    let result: Response;
    try {
      result = await route(req, env, ctx);
    } catch (e) {
      if (e instanceof Notice)
        result = message("Check your request", e.message, 400);
      else {
        console.error({ event: "request_failed" });
        result = message("Request failed", "Please try again later.", 500);
      }
    }
    const headers = new Headers(result.headers);
    headers.set("Cache-Control", "no-store");
    // A browser sends Origin: null for a form POST under no-referrer.
    // Keep the query private and suppress the referrer again on the redirect.
    const form =
      (req.method === "GET" || req.method === "HEAD") &&
      new URL(req.url).pathname === "/connect" &&
      result.ok;
    headers.set("Referrer-Policy", form ? "strict-origin" : "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://www.strava.com",
    );
    return new Response(req.method === "HEAD" ? null : result.body, {
      status: result.status,
      headers,
    });
  },
  async scheduled(_controller, env) {
    await clean(env);
    await retryAlerts(env);
  },
} satisfies ExportedHandler<Env>;
