import { bytes, hex, utf } from "./core.ts";
export type Tokens = { access_token: string; refresh_token: string };
async function key(env: Env) {
  if (!/^[\da-f]{64}$/.test(env.VAULT_KEY)) throw Error("Invalid vault key");
  return crypto.subtle.importKey(
    "raw",
    bytes(env.VAULT_KEY),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(env: Env, owner: string, t: Tokens) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = utf.encode(
    JSON.stringify({
      access_token: t.access_token,
      refresh_token: t.refresh_token,
    }),
  );
  const box = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode(owner) },
    await key(env),
    data,
  );
  return hex(iv) + hex(new Uint8Array(box));
}
export async function open(
  env: Env,
  owner: string,
  box: string,
): Promise<Tokens> {
  const data = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes(box.slice(0, 24)),
      additionalData: utf.encode(owner),
    },
    await key(env),
    bytes(box.slice(24)),
  );
  return JSON.parse(new TextDecoder().decode(data));
}

export async function encryptResult(
  env: Env,
  resource: string,
  value: unknown,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode(resource) },
    await key(env),
    utf.encode(JSON.stringify(value)),
  );
  const output = new Uint8Array(box.byteLength + iv.byteLength);
  output.set(iv);
  output.set(new Uint8Array(box), iv.byteLength);
  return output;
}
export async function decryptResult<T>(
  env: Env,
  resource: string,
  bytes: ArrayBuffer,
): Promise<T> {
  const data = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.slice(0, 12),
      additionalData: utf.encode(resource),
    },
    await key(env),
    bytes.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(data));
}
