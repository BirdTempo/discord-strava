export class DeliveryError extends Error {
  blocked: boolean;
  delay: number;
  constructor(blocked: boolean, delay: number) {
    super("Discord delivery failed");
    this.blocked = blocked;
    this.delay = delay;
  }
}
export async function discord(env: Env, path: string, body?: object) {
  const response = await fetch("https://discord.com/api/v10/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const retry = Math.ceil(Number(response.headers.get("retry-after")) || 0);
    await response.body?.cancel();
    throw new DeliveryError([403, 404].includes(response.status), retry);
  }
  return response;
}
