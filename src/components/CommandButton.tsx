"use client";

import { useState, useTransition, type ReactNode } from "react";
import { sendCommand, type Action } from "@/app/(app)/actions";

/** Botón que envía una orden a la Raspberry Pi y muestra "Enviado" un momento. */
export function CommandButton({
  action,
  children,
  className = "btn-soft",
  confirm,
  disabled,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  confirm?: string;
  disabled?: boolean;
}) {
  const [pending, start] = useTransition();
  const [sent, setSent] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={pending || disabled}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await sendCommand(action);
          if (r.ok) {
            setSent(true);
            setTimeout(() => setSent(false), 2500);
          }
        });
      }}
    >
      {pending ? "Enviando…" : sent ? "Enviado ✓" : children}
    </button>
  );
}
