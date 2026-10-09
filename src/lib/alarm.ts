import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateVapidKeys, sendPush, type VapidKeys } from "./webpush";

export type Mode = "disarmed" | "arming" | "armed" | "entry" | "alarm";

export type AlarmState = {
  mode: Mode;
  mode_since: string;
  changed_by: string | null;
  sensors: { door?: "open" | "closed"; motion?: boolean; tamper?: boolean };
  siren_on: boolean;
  on_battery: boolean | null;
  battery_pct: number | null;
  last_seen: string | null;
  device_version: string | null;
  simulated: boolean;
  last_media: string | null;
};

export type AlarmEvent = { id: number; at: string; kind: string; detail: string | null; by: string | null; media: string[] };

/** La Pi sincroniza cada 3 s: si lleva más de 30 s sin hacerlo, se considera desconectada. */
export const ONLINE_MS = 30_000;
export const isOnline = (lastSeen: string | null, now = Date.now()) => !!lastSeen && now - new Date(lastSeen).getTime() < ONLINE_MS;

export const MODE_INFO: Record<Mode, { label: string; hint: string; tone: "off" | "wait" | "on" | "alert" }> = {
  disarmed: { label: "Desarmada", hint: "La alarma no vigila. Puedes entrar.", tone: "off" },
  arming: { label: "Armando…", hint: "Sal y cierra la puerta: se arma en unos segundos.", tone: "wait" },
  armed: { label: "Armada", hint: "Vigilando la puerta y el movimiento.", tone: "on" },
  entry: { label: "Entrada detectada", hint: "Desarma ya o saltará la alarma.", tone: "alert" },
  alarm: { label: "¡ALARMA!", hint: "Intrusión detectada. La sirena está sonando.", tone: "alert" },
};

export const EVENT_INFO: Record<string, { label: string; important?: boolean }> = {
  armed: { label: "Armada" },
  disarmed: { label: "Desarmada" },
  arming: { label: "Armando" },
  entry: { label: "Puerta abierta con la alarma armada", important: true },
  alarm: { label: "¡Alarma! Intrusión", important: true },
  door_open: { label: "Puerta abierta" },
  door_closed: { label: "Puerta cerrada" },
  motion: { label: "Movimiento" },
  tamper: { label: "Sabotaje (tapa abierta o cable cortado)", important: true },
  power_lost: { label: "Corte de luz: funcionando con batería", important: true },
  power_restored: { label: "Luz recuperada" },
  battery_low: { label: "Batería baja", important: true },
  siren_off: { label: "Sirena parada" },
  siren_test: { label: "Prueba de sirena" },
  snapshot: { label: "Foto" },
  offline: { label: "Trastero sin conexión", important: true },
  online: { label: "Conexión recuperada" },
  started: { label: "Equipo arrancado" },
};

export const eventLabel = (kind: string) => EVENT_INFO[kind]?.label ?? kind;

/** Comprueba la clave del dispositivo (solo se guarda su huella SHA-256). */
export async function checkDeviceKey(db: SupabaseClient, key: string | null) {
  if (!key) return false;
  const { data } = await db.from("app_secrets").select("value").eq("name", "alarm_device_key_hash").maybeSingle();
  if (!data?.value) return false;
  const hash = Buffer.from(crypto.createHash("sha256").update(key).digest("hex"));
  const stored = Buffer.from(String(data.value));
  // timingSafeEqual lanza una excepción si las longitudes no coinciden
  return hash.length === stored.length && crypto.timingSafeEqual(hash, stored);
}

export function newDeviceKey() {
  const key = crypto.randomBytes(24).toString("base64url");
  return { key, hash: crypto.createHash("sha256").update(key).digest("hex") };
}

/** Claves de los avisos: las mismas que Carga Kia VBI (misma base de datos). */
export async function getVapidKeys(db: SupabaseClient): Promise<VapidKeys> {
  const { data } = await db.from("app_secrets").select("name, value").in("name", ["vapid_public", "vapid_private"]);
  const pub = data?.find((r) => r.name === "vapid_public")?.value;
  const priv = data?.find((r) => r.name === "vapid_private")?.value;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const keys = generateVapidKeys();
  await db.from("app_secrets").upsert(
    [
      { name: "vapid_public", value: keys.publicKey },
      { name: "vapid_private", value: keys.privateKey },
    ],
    { onConflict: "name", ignoreDuplicates: true },
  );
  const { data: again } = await db.from("app_secrets").select("name, value").in("name", ["vapid_public", "vapid_private"]);
  return {
    publicKey: again?.find((r) => r.name === "vapid_public")?.value ?? keys.publicKey,
    privateKey: again?.find((r) => r.name === "vapid_private")?.value ?? keys.privateKey,
  };
}

export async function publicVapidKey() {
  try {
    const { createAdminClient } = await import("./supabase/admin");
    return (await getVapidKeys(createAdminClient())).publicKey;
  } catch (e) {
    console.error(e);
    return "";
  }
}

export async function notifyAll(
  db: SupabaseClient,
  msg: { title: string; body: string; url?: string; tag: string; image?: string },
  onlyUser?: string,
) {
  let q = db.from("alarm_push_subscriptions").select("endpoint, p256dh, auth");
  if (onlyUser) q = q.eq("user_id", onlyUser);
  const { data: subs } = await q;
  if (!subs?.length) return 0;
  const keys = await getVapidKeys(db);
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      const r = await sendPush(s, { url: "/inicio", ...msg }, keys);
      if (r === "ok") sent++;
      if (r === "gone") await db.from("alarm_push_subscriptions").delete().eq("endpoint", s.endpoint);
    }),
  );
  return sent;
}

export function appUrl() {
  return process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
}
