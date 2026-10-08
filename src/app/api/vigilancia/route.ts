import { NextResponse } from "next/server";
import { notifyAll } from "@/lib/alarm";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** El reloj de la base de datos llama aquí cada minuto: avisa si el trastero deja de conectar y cuando vuelve. */
export async function GET(request: Request) {
  const db = createAdminClient();
  const { data: secret } = await db.from("app_secrets").select("value").eq("name", "cron").single();
  if (!secret?.value || request.headers.get("x-cron-secret") !== secret.value) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  const { data: s } = await db.from("alarm_state").select("last_seen, offline_notified_at, mode").eq("id", 1).single();
  if (!s?.last_seen) return NextResponse.json({ skipped: "sin equipo todavía" });
  const silentMin = (Date.now() - new Date(s.last_seen).getTime()) / 60_000;

  if (silentMin >= 3 && !s.offline_notified_at) {
    await db.from("alarm_state").update({ offline_notified_at: new Date().toISOString() }).eq("id", 1);
    await db.from("alarm_events").insert({ kind: "offline", detail: `Sin noticias del trastero desde hace ${Math.round(silentMin)} min` });
    const sent = await notifyAll(db, {
      title: "⚠️ Trastero sin conexión",
      body: `La alarma no conecta desde hace ${Math.round(silentMin)} min (¿corte de luz o de wifi?). Si estaba armada, sigue vigilando y sonará igual.`,
      tag: "alarma-offline",
    });
    return NextResponse.json({ offline: true, sent });
  }
  if (silentMin < 1 && s.offline_notified_at) {
    await db.from("alarm_state").update({ offline_notified_at: null }).eq("id", 1);
    await db.from("alarm_events").insert({ kind: "online" });
    const sent = await notifyAll(db, { title: "✅ Trastero conectado de nuevo", body: "La alarma vuelve a tener conexión.", tag: "alarma-offline" });
    return NextResponse.json({ online: true, sent });
  }
  return NextResponse.json({ ok: true, silentMin: Math.round(silentMin * 10) / 10 });
}
