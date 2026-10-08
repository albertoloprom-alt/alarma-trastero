import crypto from "node:crypto";

/**
 * Envío de notificaciones Web Push (RFC 8030) con cifrado aes128gcm (RFC 8291) y firma VAPID (RFC 8292),
 * usando solo el módulo crypto de Node.
 */

const VAPID_SUBJECT = "mailto:albertoloprom@gmail.com";

export type VapidKeys = { publicKey: string; privateKey: string };

export type PushSubscriptionData = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; tag?: string; image?: string };

const b64u = (b: Buffer) => b.toString("base64url");
const fromB64u = (s: string) => Buffer.from(s, "base64url");

function vapidKeyObject(keys: VapidKeys) {
  const d = keys.privateKey;
  const pub = fromB64u(keys.publicKey);
  return crypto.createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
  });
}

function vapidAuthorization(endpoint: string, keys: VapidKeys) {
  const aud = new URL(endpoint).origin;
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64u(
    Buffer.from(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUBJECT })),
  );
  const unsigned = `${header}.${payload}`;
  const signature = crypto.sign("sha256", Buffer.from(unsigned), { key: vapidKeyObject(keys), dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${b64u(signature)}, k=${keys.publicKey}`;
}

/** Cifra el contenido para un dispositivo concreto (formato aes128gcm de un solo bloque). */
export function encryptPayload(sub: PushSubscriptionData, plaintext: Buffer) {
  const uaPublic = fromB64u(sub.p256dh);
  const authSecret = fromB64u(sub.auth);
  const local = crypto.createECDH("prime256v1");
  local.generateKeys();
  const asPublic = local.getPublicKey();
  const shared = local.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, encrypted]);
}

/** Envía una notificación. Devuelve "gone" si el dispositivo ya no existe (hay que borrarlo). */
export async function sendPush(sub: PushSubscriptionData, msg: PushMessage, keys: VapidKeys): Promise<"ok" | "gone" | "error"> {
  try {
    const body = encryptPayload(sub, Buffer.from(JSON.stringify(msg)));
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidAuthorization(sub.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "high",
      },
      body,
    });
    if (res.status === 404 || res.status === 410) return "gone";
    if (!res.ok) {
      console.error("push", res.status, await res.text().catch(() => ""));
      return "error";
    }
    return "ok";
  } catch (e) {
    console.error("push", e);
    return "error";
  }
}

/** Genera un par de claves VAPID nuevo (P-256). */
export function generateVapidKeys(): VapidKeys {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}
