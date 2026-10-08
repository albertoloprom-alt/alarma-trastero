"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { CalendarIcon, GearIcon, LogoutIcon, ShieldIcon } from "./icons";

const MAIN = [
  { href: "/inicio", label: "Alarma", icon: ShieldIcon },
  { href: "/historial", label: "Historial", icon: CalendarIcon },
  { href: "/ajustes", label: "Ajustes", icon: GearIcon },
];

export function Shell({ children, email }: { children: React.ReactNode; email?: string }) {
  const pathname = usePathname();
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => setPending(null), [pathname]);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  const current = pending ?? pathname;
  const isActive = (href: string) => current === href || current.startsWith(href + "/");

  return (
    <div className="min-h-dvh md:flex">
      <a href="#contenido" className="skip-link">
        Saltar al contenido
      </a>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-sidebar px-3 py-5 md:flex">
        <Link href="/inicio" className="mb-6 flex items-center gap-2 px-3">
          <Logo size={32} />
          <span className="text-[17px] font-bold tracking-tight">Alarma Trastero</span>
        </Link>
        <nav className="flex-1 space-y-0.5" aria-label="Principal">
          {MAIN.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setPending(item.href)}
                aria-current={active ? "page" : undefined}
                className={`nav-item ${active ? "nav-item-active" : ""}`}
              >
                <Icon size={19} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <form action="/auth/signout" method="post" className="border-t border-line pt-3">
          <button className="nav-item w-full text-muted" title={email}>
            <LogoutIcon size={18} />
            Cerrar sesión
          </button>
        </form>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-sidebar px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden">
          <Link href="/inicio" className="flex items-center gap-2">
            <Logo size={28} />
            <span className="font-bold">Alarma Trastero</span>
          </Link>
          <form action="/auth/signout" method="post">
            <button className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:bg-hover" aria-label="Cerrar sesión">
              <LogoutIcon size={18} />
            </button>
          </form>
        </header>

        <main id="contenido" className="mx-auto w-full max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pb-16 md:pt-10">
          {children}
        </main>
      </div>

      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {MAIN.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setPending(item.href)}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-14 select-none flex-col items-center justify-center gap-0.5 py-1.5 text-xs transition-opacity active:opacity-60 ${
                active ? "font-bold text-accent" : "font-medium text-muted"
              }`}
            >
              <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${active ? "bg-accent-soft" : ""}`}>
                <Icon size={21} />
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
