"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BellIcon } from "./icons";

type State = "loading" | "unsupported" | "needs-install" | "off" | "denied" | "on";

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isInstalledApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function keyBytes(base64url: string) {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  const supabase = createClient();
  const { error } = await supabase.from("alarm_push_subscriptions").upsert(
    { endpoint: sub.endpoint, p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    { onConflict: "endpoint" },
  );
  if (error) throw error;
}

/** Activa los avisos en este dispositivo (cada persona en su móvil). */
export function PushSetup({ publicKey, compact = false }: { publicKey: string; compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!publicKey) return setState("unsupported");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIOS() && !isInstalledApp() ? "needs-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        setState("on");
        saveSubscription(sub).catch(() => {});
      } else {
        setState("off");
      }
    })().catch(() => setState("unsupported"));
  }, [publicKey]);

  async function enable() {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await saveSubscription(sub);
      setState("on");
      await fetch("/api/avisos/prueba", { method: "POST" });
      setMessage("Listo. Te acabamos de enviar un aviso de prueba.");
    } catch {
      setMessage("No se pudieron activar los avisos. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/avisos/prueba", { method: "POST" });
      const json = (await res.json()) as { sent?: number };
      setMessage(json.sent ? "Aviso de prueba enviado." : "No se pudo enviar. Vuelve a activar los avisos.");
      if (!json.sent) setState("off");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading" || state === "unsupported") return null;

  if (state === "on" && compact) return null;

  if (state === "on") {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <BellIcon size={15} className="text-accent" />
        Avisos activados en este dispositivo.
        <button type="button" onClick={test} disabled={busy} className="font-medium text-accent underline underline-offset-2">
          {busy ? "Enviando…" : "Enviar prueba"}
        </button>
        {message && <span role="status">{message}</span>}
      </p>
    );
  }

  return (
    <div className="panel mt-6 flex items-start gap-3 p-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
        <BellIcon size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Avisos en este dispositivo</p>
        {state === "needs-install" && (
          <p className="mt-1 text-sm text-muted">
            En el iPhone, los avisos solo funcionan abriendo Alarma Trastero desde su icono de la pantalla de inicio.
          </p>
        )}
        {state === "denied" && (
          <p className="mt-1 text-sm text-muted">
            Los avisos están bloqueados. Actívalos en Ajustes del móvil → Notificaciones → Alarma Trastero.
          </p>
        )}
        {state === "off" && (
          <>
            <p className="mt-1 text-sm text-muted">Recibirás un aviso al instante si salta la alarma, se corta la luz o el trastero se queda sin conexión.</p>
            <button type="button" onClick={enable} disabled={busy} className="btn mt-3">
              {busy ? "Activando…" : "Activar avisos"}
            </button>
          </>
        )}
        {message && (
          <p className="mt-2 text-sm text-muted" role="status">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
