import { createECDH, createPublicKey, verify as nodeVerify } from "node:crypto";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  b64u,
  encryptPayload,
  generateVapid,
  sendPush,
} from "../../../../supabase/functions/_shared/webpush";

const ece = createRequire(import.meta.url)("http_ece") as {
  decrypt(b: Buffer, p: { version: string; privateKey: unknown; authSecret: Buffer }): Buffer;
};

/** A browser's side of a subscription: keys it keeps, and the public values it gives the server. */
function browser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  return {
    ecdh,
    auth,
    sub: {
      endpoint: "https://push.example.com/send/abc",
      p256dh: b64u.encode(new Uint8Array(ecdh.getPublicKey())),
      auth: b64u.encode(new Uint8Array(auth)),
    },
  };
}

describe("web push encryption", () => {
  it("can be decrypted by an independent implementation (http_ece)", async () => {
    const b = browser();
    const message = new TextEncoder().encode(
      JSON.stringify({ title: "Approval waiting", body: "ünïcode ✓" }),
    );
    const body = await encryptPayload(b.sub, message);
    const plain = ece.decrypt(Buffer.from(body), {
      version: "aes128gcm",
      privateKey: b.ecdh,
      authSecret: b.auth,
    });
    expect(JSON.parse(plain.toString("utf8"))).toEqual({
      title: "Approval waiting",
      body: "ünïcode ✓",
    });
  });

  it("uses a new salt and key every time", async () => {
    const b = browser();
    const m = new TextEncoder().encode("same");
    const [x, y] = [await encryptPayload(b.sub, m), await encryptPayload(b.sub, m)];
    expect(Buffer.from(x).equals(Buffer.from(y))).toBe(false);
  });

  it("writes the header the standard asks for", async () => {
    const b = browser();
    const body = await encryptPayload(b.sub, new TextEncoder().encode("hi"));
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(body[21]).toBe(4); // an uncompressed P-256 point
  });
});

describe("sending", () => {
  it("posts an encrypted body with a VAPID header that verifies against the public key", async () => {
    const vapid = { ...(await generateVapid()), subject: "https://app.example.com" };
    const b = browser();
    let seen: { url: string; init: RequestInit } | null = null;
    const out = await sendPush(
      async (url, init) => {
        seen = { url, init: init! };
        return new Response(null, { status: 201 });
      },
      b.sub,
      { title: "Run failed", url: "/executions?run=1" },
      vapid,
      1_800_000_000_000,
    );
    expect(out).toEqual({ ok: true });
    const h = seen!.init.headers as Record<string, string>;
    expect(seen!.url).toBe(b.sub.endpoint);
    expect(h["Content-Encoding"]).toBe("aes128gcm");
    expect(h.TTL).toBe("86400");
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h.Authorization!);
    expect(m).not.toBeNull();
    expect(m![4]).toBe(vapid.public);
    const claims = JSON.parse(Buffer.from(m![2]!, "base64url").toString());
    expect(claims).toMatchObject({
      aud: "https://push.example.com",
      sub: "https://app.example.com",
    });
    expect(claims.exp).toBe(1_800_000_000 + 12 * 3600);
    // The signature checks out with the public key alone.
    const pub = Buffer.from(b64u.decode(vapid.public));
    const key = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: b64u.encode(pub.subarray(1, 33)),
        y: b64u.encode(pub.subarray(33)),
      },
      format: "jwk",
    });
    expect(
      nodeVerify(
        "sha256",
        Buffer.from(`${m![1]}.${m![2]}`),
        { key, dsaEncoding: "ieee-p1363" },
        Buffer.from(m![3]!, "base64url"),
      ),
    ).toBe(true);
    // And the body decrypts to what was sent.
    const plain = ece.decrypt(Buffer.from(seen!.init.body as Uint8Array), {
      version: "aes128gcm",
      privateKey: b.ecdh,
      authSecret: b.auth,
    });
    expect(JSON.parse(plain.toString())).toEqual({ title: "Run failed", url: "/executions?run=1" });
  });

  it("marks a dropped subscription as gone, and a hiccup as not gone", async () => {
    const vapid = { ...(await generateVapid()), subject: "https://app.example.com" };
    const b = browser();
    const reply = (status: number) => async () => new Response(null, { status });
    expect(await sendPush(reply(410), b.sub, {}, vapid)).toEqual({
      ok: false,
      gone: true,
      status: 410,
    });
    expect(await sendPush(reply(404), b.sub, {}, vapid)).toEqual({
      ok: false,
      gone: true,
      status: 404,
    });
    expect(await sendPush(reply(503), b.sub, {}, vapid)).toEqual({
      ok: false,
      gone: false,
      status: 503,
    });
    const down = async () => {
      throw new Error("network");
    };
    expect(await sendPush(down, b.sub, {}, vapid)).toEqual({
      ok: false,
      gone: false,
      status: null,
    });
  });

  it("refuses anything but an https address", async () => {
    const vapid = { ...(await generateVapid()), subject: "https://app.example.com" };
    const b = browser();
    let called = false;
    const out = await sendPush(
      async () => ((called = true), new Response(null, { status: 201 })),
      { ...b.sub, endpoint: "http://169.254.169.254/latest" },
      {},
      vapid,
    );
    expect(out.ok).toBe(false);
    expect(called).toBe(false);
  });
});
