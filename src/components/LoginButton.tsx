"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const PENDING = "alarma:login-pendiente";
const MAX_WAIT_MS = 10 * 60 * 1000;

type Pending = { nonce: string; at: number };

function randomHex(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function readPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING) ?? "null") as Pending | null;
    return p && Date.now() - p.at < MAX_WAIT_MS ? p : null;
  } catch {
    return null;
  }
}

function clearPending() {
  try {
    localStorage.removeItem(PENDING);
  } catch {
    /* nada */
  }
}

/** ¿Se está usando como app desde el icono de la pantalla de inicio? */
function isInstalledApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function LoginButton() {
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // En el iPhone (app desde el icono), Google se abre en una ventana aparte que no comparte sesión
  // con la app. Mientras tanto, la app comprueba si esa ventana ha terminado y recoge el inicio de sesión.
  useEffect(() => {
    const pending = readPending();
    if (!pending) return;
    if (isInstalledApp()) setWaiting(true);
    const supabase = createClient();
    let busy = false;
    let finished = false;

    async function check() {
      if (busy || finished) return;
      if (!readPending()) {
        finished = true;
        setWaiting(false);
        return;
      }
      busy = true;
      try {
        const { data } = await supabase.rpc("take_auth_handoff", { p_nonce: pending!.nonce });
        const handoff = data as { code: string; flow_id: string | null } | null;
        if (handoff?.code) {
          finished = true;
          const { error } = await supabase.auth.exchangeCodeForSession(
            handoff.code,
            handoff.flow_id ? { flowId: handoff.flow_id } : undefined,
          );
          clearPending();
          window.location.replace(error ? "/login?error=auth" : "/inicio");
        }
      } catch {
        /* sin conexión: se reintenta en el siguiente ciclo */
      } finally {
        busy = false;
      }
    }

    check();
    const timer = setInterval(check, 1500);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [attempt]);

  async function signIn() {
    setLoading(true);
    let callback = `${window.location.origin}/auth/callback`;
    // Solo en la app del icono: la ventana de Google dejará el código para que lo recoja esta pantalla.
    if (isInstalledApp()) {
      const nonce = randomHex();
      try {
        localStorage.setItem(PENDING, JSON.stringify({ nonce, at: Date.now() } satisfies Pending));
        callback += `?h=${nonce}`;
        setAttempt((n) => n + 1);
      } catch {
        /* sin almacenamiento: inicio de sesión normal */
      }
    }
    const supabase = createClient();
    await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback } });
  }

  return (
    <div>
      <button
        onClick={signIn}
        disabled={loading}
        className="inline-flex w-full items-center justify-center gap-3 rounded-xl border border-field bg-surface px-4 py-3 font-semibold transition-colors duration-150 hover:bg-hover disabled:opacity-60"
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {loading && !waiting ? "Redirigiendo…" : "Entrar con Google"}
      </button>
      {waiting && (
        <p className="motion-enter mt-4 text-sm text-muted" role="status">
          Esperando a Google… Cuando termines en la otra ventana, ciérrala y volverás aquí con la sesión iniciada.
        </p>
      )}
    </div>
  );
}
