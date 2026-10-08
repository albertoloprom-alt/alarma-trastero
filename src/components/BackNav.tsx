import Link from "next/link";
import { ArrowLeftIcon, ShieldIcon } from "./icons";

/** Botón pequeño de cabecera para volver a la pantalla Alarma (como el de Inicio en Cerebro ALR). */
export function BackNav() {
  return (
    <nav className="-ml-3 mb-1 flex items-center" aria-label="Navegación">
      <Link
        href="/inicio"
        aria-label="Volver a Alarma"
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
      >
        <ArrowLeftIcon size={18} />
        <ShieldIcon size={16} />
        Alarma
      </Link>
    </nav>
  );
}
