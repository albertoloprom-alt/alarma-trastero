"use client";

import { useState, useTransition } from "react";
import { generateDeviceKey } from "@/app/(app)/actions";

/** Genera la clave de la Raspberry Pi. Se muestra una sola vez; crear otra invalida la anterior. */
export function DeviceKey({ hasKey }: { hasKey: boolean }) {
  const [key, setKey] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3">
      {key ? (
        <div className="rounded-xl bg-accent-soft p-3">
          <p className="text-sm font-semibold">Clave del equipo (cópiala ahora, no se vuelve a mostrar):</p>
          <code className="mt-1 block break-all rounded-lg bg-surface p-2 text-sm">{key}</code>
          <button
            type="button"
            className="btn-soft mt-2"
            onClick={() => navigator.clipboard.writeText(key).then(() => setCopied(true))}
          >
            {copied ? "Copiada ✓" : "Copiar"}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-soft"
          disabled={pending}
          onClick={() => {
            if (hasKey && !window.confirm("La clave actual dejará de funcionar. ¿Crear una nueva?")) return;
            start(async () => setKey(await generateDeviceKey()));
          }}
        >
          {pending ? "Creando…" : hasKey ? "Crear clave nueva" : "Crear clave del equipo"}
        </button>
      )}
    </div>
  );
}
