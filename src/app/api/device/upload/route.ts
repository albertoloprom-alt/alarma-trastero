import { NextResponse } from "next/server";
import { checkDeviceKey } from "@/lib/alarm";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const EXT = new Set(["jpg", "jpeg", "png", "mp4"]);

/**
 * Vercel no acepta peticiones de más de 4,5 MB, así que los ficheros grandes (los vídeos) no pueden ir en
 * /api/device/event. La Pi pide aquí una URL firmada, sube el fichero directamente a Supabase Storage y
 * después manda el evento con la ruta en el campo "media_path".
 * Entrada: { "name": "1234.mp4", "at": "2026-10-09T15:00:00Z" }. Salida: { path, url }.
 */
export async function POST(request: Request) {
  const db = createAdminClient();
  if (!(await checkDeviceKey(db, request.headers.get("x-device-key")))) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { name?: string; at?: string };
  const ext = String(body.name ?? "").split(".").pop()?.toLowerCase() ?? "";
  if (!EXT.has(ext)) return NextResponse.json({ error: "tipo de fichero no válido" }, { status: 400 });
  const atRaw = body.at ? new Date(body.at) : new Date();
  const at = Number.isNaN(atRaw.getTime()) ? new Date() : atRaw;
  const path = `${at.toISOString().slice(0, 10)}/${at.getTime()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { data, error } = await db.storage.from("alarm-media").createSignedUploadUrl(path, { upsert: true });
  if (error || !data) return NextResponse.json({ error: "no se pudo preparar la subida" }, { status: 500 });
  return NextResponse.json({ path: data.path, url: data.signedUrl });
}
