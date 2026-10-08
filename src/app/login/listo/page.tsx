import { ContinueInApp } from "@/components/ContinueInApp";
import { Logo } from "@/components/Logo";

/** Se ve en la ventana aparte de Google (app del iPhone) cuando el inicio de sesión ha terminado. */
export default async function LoginListoPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar p-6">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto block w-fit">
          <Logo size={56} />
        </span>
        {error ? (
          <>
            <h1 className="mt-5 text-2xl font-bold tracking-tight">No se pudo completar</h1>
            <p className="mt-2 text-muted">Cierra esta ventana y vuelve a pulsar «Entrar con Google» en la app.</p>
          </>
        ) : (
          <>
            <ContinueInApp />
            <h1 className="mt-5 text-2xl font-bold tracking-tight">Listo</h1>
            <p className="mt-2 text-[17px] text-muted">
              Cierra esta ventana (botón «OK» o «✕» arriba) y vuelve a Alarma Trastero. La sesión se abrirá sola.
            </p>
            <a href="/inicio" className="mt-8 inline-block text-sm font-medium text-muted underline underline-offset-2">
              No veo ninguna ventana que cerrar
            </a>
          </>
        )}
      </div>
    </main>
  );
}
