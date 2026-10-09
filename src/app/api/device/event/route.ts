import { NextResponse } from "next/server";
import { EVENT_INFO, checkDeviceKey, eventLabel, notifyAll } from "@/lib/alarm";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", mp4: "video/mp4" };
const MEDIA_PATH = /^\d{4}-\d{2}-\d{2}\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|mp4)$/;

/**
 * La Raspberry Pi envía aquí cada evento (multipart: kind, detail, by, at y ficheros "media").
 * Se guardan las fotos/vídeos en el almacenamiento privado y, si es importante, se avisa a los móviles.
 */
export async function POST(request: Request) {
  const db = createAdminClient();
  if (!(await checkDeviceKey(db, request.headers.get("x-device-key")))) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  const form = await request.formData();
  const kind = String(form.get("kind") ?? "").slice(0, 40);
  if (!kind) return NextResponse.json({ error: "falta kind" }, { status: 400 });
  const detail = form.get("detail") ? String(form.get("detail")).slice(0, 300) : null;
  const by = form.get("by") ? String(form.get("by")).slice(0, 40) : null;
  const atRaw = form.get("at") ? new Date(String(form.get("at"))) : new Date();
  const at = Number.isNaN(atRaw.getTime()) ? new Date() : atRaw;

  const media: string[] = [];
  const files = form.getAll("media").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
  for (const [i, f] of files.slice(0, 10).entries()) {
    const ext = (f.name.split(".").pop() ?? "jpg").toLowerCase();
    if (!MIME[ext] || f.size > 45 * 1024 * 1024) continue;
    const path = `${at.toISOString().slice(0, 10)}/${at.getTime()}-${kind}-${i}.${ext}`;
    const { error } = await db.storage.from("alarm-media").upload(path, Buffer.from(await f.arrayBuffer()), { contentType: MIME[ext], upsert: true });
    if (!error) media.push(path);
  }
  // Ficheros grandes ya subidos por la Pi con una URL firmada de /api/device/upload
  for (const p of form.getAll("media_path").map(String).slice(0, 10)) {
    if (MEDIA_PATH.test(p)) media.push(p);
  }

  const { data: ev } = await db.from("alarm_events").insert({ at: at.toISOString(), kind, detail, by, media }).select("id").single();
  const firstImage = media.find((m) => !m.endsWith(".mp4"));
  if (firstImage) await db.from("alarm_state").update({ last_media: firstImage }).eq("id", 1);

  const { data: settings } = await db.from("alarm_settings").select("notify_door_disarmed").eq("id", 1).single();
  const important = EVENT_INFO[kind]?.important || (kind === "door_open" && settings?.notify_door_disarmed);
  let sent = 0;
  // Solo se avisa de eventos recientes (los que llegan tarde tras un corte de internet van al historial).
  if (important && Date.now() - at.getTime() < 15 * 60_000) {
    let image: string | undefined;
    if (firstImage) {
      const { data } = await db.storage.from("alarm-media").createSignedUrl(firstImage, 7 * 24 * 3600);
      image = data?.signedUrl;
    }
    sent = await notifyAll(db, {
      title: kind === "alarm" ? "🚨 ¡Alarma en el trastero!" : `⚠️ ${eventLabel(kind)}`,
      body: detail ?? (kind === "alarm" ? "Intrusión detectada. Abre la app para ver la foto y parar la sirena." : eventLabel(kind)),
      tag: `alarma-${kind}-${ev?.id ?? Date.now()}`,
      url: "/inicio",
      image,
    });
  }
  return NextResponse.json({ ok: true, id: ev?.id, media: media.length, sent });
}
