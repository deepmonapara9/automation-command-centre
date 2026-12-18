// Web Push, written with the standard WebCrypto API so it runs in the worker and in tests.
// Encryption: RFC 8291 (aes128gcm). Sender identity: RFC 8292 (VAPID).

export type PushSub = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { public: string; private: string; subject: string };
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type PushOutcome = { ok: true } | { ok: false; gone: boolean; status: number | null };

const enc = new TextEncoder();

export const b64u = {
  encode(bytes: Uint8Array): string {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string): Uint8Array {
    const pad = "=".repeat((4 - (text.length % 4)) % 4);
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** A new key pair for signing pushes: the public half is shared with browsers, the private half stays on the server. */
export async function generateVapid(): Promise<{ public: string; private: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { public: b64u.encode(raw), private: jwk.d! };
}

async function signJwt(audience: string, v: Vapid, now: number): Promise<string> {
  const pub = b64u.decode(v.public);
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    d: v.private,
    x: b64u.encode(pub.slice(1, 33)),
    y: b64u.encode(pub.slice(33, 65)),
  };
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const head = b64u.encode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u.encode(
    enc.encode(
      JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject }),
    ),
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      enc.encode(`${head}.${body}`),
    ),
  );
  return `${head}.${body}.${b64u.encode(sig)}`;
}

const hkdf = async (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
      await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]),
      bytes * 8,
    ),
  );

/** Encrypts a message for one browser. Returns the request body. */
export async function encryptPayload(
  sub: Pick<PushSub, "p256dh" | "auth">,
  message: Uint8Array,
  fixed?: { salt: Uint8Array; keys: CryptoKeyPair },
): Promise<Uint8Array> {
  const uaPublic = b64u.decode(sub.p256dh);
  const authSecret = b64u.decode(sub.auth);
  const keys =
    fixed?.keys ??
    ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, keys.privateKey, 256),
  );

  const ikm = await hkdf(
    shared,
    authSecret,
    concat(enc.encode("WebPush: info\0"), uaPublic, asPublic),
    32,
  );
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, enc.encode("Content-Encoding: nonce\0"), 12);

  // One record: the message, then 0x02 to mark it as the last one.
  const plain = concat(message, new Uint8Array([2]));
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource },
      aes,
      plain as BufferSource,
    ),
  );

  const header = new Uint8Array(21 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/** Sends one notification. A 404 or 410 means the browser has dropped the subscription ("gone"). */
export async function sendPush(
  f: Fetch,
  sub: PushSub,
  payload: unknown,
  vapid: Vapid,
  now = Date.now(),
): Promise<PushOutcome> {
  let url: URL;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return { ok: false, gone: true, status: null };
  }
  if (url.protocol !== "https:") return { ok: false, gone: true, status: null };
  try {
    const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)));
    const jwt = await signJwt(url.origin, vapid, now);
    const res = await f(sub.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
        Authorization: `vapid t=${jwt}, k=${vapid.public}`,
      },
      body: body as BodyInit,
    });
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch {
    return { ok: false, gone: false, status: null };
  }
}
