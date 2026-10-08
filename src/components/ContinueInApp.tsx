"use client";

import { useEffect } from "react";

/**
 * Si esta pantalla de "Listo" aparece dentro de la propia app del icono (y no en la ventana
 * aparte de Google), no tiene sentido quedarse aquí: se salta directamente a la app.
 */
export function ContinueInApp() {
  useEffect(() => {
    const installed =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (installed) window.location.replace("/inicio");
  }, []);
  return null;
}
