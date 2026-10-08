"use client";

import { useState, useTransition } from "react";
import { saveSettings } from "@/app/(app)/actions";

type S = { exit_delay: number; entry_delay: number; siren_seconds: number; siren_enabled: boolean; notify_door_disarmed: boolean };

export function SettingsForm({ s }: { s: S }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      action={(fd) =>
        start(async () => {
          const r = await saveSettings(fd);
          setMsg(r.error ?? "Guardado ✓");
          setTimeout(() => setMsg(null), 2500);
        })
      }
      className="grid gap-4"
    >
      <div className="grid grid-cols-3 gap-3">
        <label className="text-sm font-semibold text-muted">
          Salida (s)
          <input name="exit_delay" type="number" min={0} max={300} defaultValue={s.exit_delay} className="input mt-1 tabular-nums" />
        </label>
        <label className="text-sm font-semibold text-muted">
          Entrada (s)
          <input name="entry_delay" type="number" min={0} max={300} defaultValue={s.entry_delay} className="input mt-1 tabular-nums" />
        </label>
        <label className="text-sm font-semibold text-muted">
          Sirena (s)
          <input name="siren_seconds" type="number" min={0} max={900} defaultValue={s.siren_seconds} className="input mt-1 tabular-nums" />
        </label>
      </div>
      <p className="-mt-2 text-xs text-muted">
        Salida: tiempo para salir tras armar. Entrada: tiempo para desarmar desde el móvil tras abrir la puerta. Sirena: cuánto suena.
      </p>
      <label className="flex items-center gap-3 text-[15px]">
        <input name="siren_enabled" type="checkbox" defaultChecked={s.siren_enabled} className="h-5 w-5 accent-[var(--color-accent)]" />
        Sirena activada (si la desactivas, solo avisa al móvil)
      </label>
      <label className="flex items-center gap-3 text-[15px]">
        <input name="notify_door_disarmed" type="checkbox" defaultChecked={s.notify_door_disarmed} className="h-5 w-5 accent-[var(--color-accent)]" />
        Avisar también al abrir la puerta con la alarma desarmada
      </label>
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        {msg && <span className="text-sm text-muted" role="status">{msg}</span>}
      </div>
    </form>
  );
}
