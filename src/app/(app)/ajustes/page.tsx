import { BackNav } from "@/components/BackNav";
import { CommandButton } from "@/components/CommandButton";
import { DeviceKey } from "@/components/DeviceKey";
import { PushSetup } from "@/components/PushSetup";
import { SettingsForm } from "@/components/SettingsForm";
import { isOnline, publicVapidKey } from "@/lib/alarm";
import { ago } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AjustesPage() {
  const db = await createClient();
  const [{ data: s }, { data: st }, keys, { data: keyRow }] = await Promise.all([
    db.from("alarm_settings").select("*").eq("id", 1).single(),
    db.from("alarm_state").select("last_seen, device_version, simulated").eq("id", 1).single(),
    publicVapidKey(),
    createAdminClient().from("app_secrets").select("name").eq("name", "alarm_device_key_hash").maybeSingle(),
  ]);
  const online = isOnline(st?.last_seen ?? null);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

  return (
    <div>
      <BackNav />
      <h1 className="page-title">Ajustes</h1>

      <section className="panel mt-6 p-5">
        <h2 className="text-lg font-bold">Funcionamiento</h2>
        <div className="mt-3">
          <SettingsForm
            s={{
              exit_delay: s?.exit_delay ?? 30,
              entry_delay: s?.entry_delay ?? 20,
              siren_seconds: s?.siren_seconds ?? 180,
              siren_enabled: s?.siren_enabled ?? true,
              notify_door_disarmed: s?.notify_door_disarmed ?? false,
            }}
          />
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-lg font-bold">Avisos</h2>
        <p className="mt-1 text-sm text-muted">Cada persona los activa en su propio móvil.</p>
        <PushSetup publicKey={keys} />
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-lg font-bold">Equipo del trastero</h2>
        <p className="mt-1 text-[15px] text-muted">
          {st?.last_seen
            ? `${online ? "Conectado" : "Desconectado"} · última señal ${ago(st.last_seen)}${st.device_version ? ` · versión ${st.device_version}` : ""}${st.simulated ? " · simulación" : ""}`
            : "Aún no se ha conectado."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <CommandButton action="siren_test" disabled={!online}>Probar sirena (2 s)</CommandButton>
          <CommandButton action="snapshot" disabled={!online}>Hacer foto</CommandButton>
        </div>
        {st?.simulated && (
          <div className="mt-4 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">Simulador (el equipo está en modo prueba)</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <CommandButton action="sim_door">Abrir/cerrar puerta</CommandButton>
              <CommandButton action="sim_motion">Movimiento</CommandButton>
              <CommandButton action="sim_tamper">Sabotaje</CommandButton>
              <CommandButton action="sim_power">Cortar/volver luz</CommandButton>
            </div>
          </div>
        )}

        <h3 className="mt-6 font-semibold">Conectar la Raspberry Pi</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Crea la clave del equipo (abajo) y cópiala.</li>
          <li>En la Pi, instala el programa con la guía del repositorio (carpeta <code>pi/</code>).</li>
          <li>En su configuración pon estos datos y la clave:</li>
        </ol>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-hover p-3 text-xs">{`SUPABASE_URL=${supabaseUrl}
SUPABASE_KEY=${publishable}
APP_URL=https://alarma-trastero.vercel.app
DEVICE_KEY=(la clave)`}</pre>
        <DeviceKey hasKey={!!keyRow} />
      </section>
    </div>
  );
}
