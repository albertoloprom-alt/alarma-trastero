import { LoginButton } from "@/components/LoginButton";
import { Logo } from "@/components/Logo";

const ERRORS: Record<string, string> = {
  unauthorized: "Esta cuenta de Google no tiene acceso. Entra con una cuenta autorizada.",
  auth: "No se pudo completar el inicio de sesión. Vuelve a intentarlo.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar p-6">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto block w-fit">
          <Logo size={56} />
        </span>
        <h1 className="mt-5 text-3xl font-bold tracking-tight">Alarma Trastero</h1>
        <p className="mt-1 text-muted">Activa la alarma, mira la cámara y recibe avisos.</p>
        {error && ERRORS[error] && (
          <p className="motion-enter mt-6 rounded-xl bg-danger/10 p-3 text-sm text-danger">{ERRORS[error]}</p>
        )}
        <div className="mt-8">
          <LoginButton />
        </div>
      </div>
    </main>
  );
}
