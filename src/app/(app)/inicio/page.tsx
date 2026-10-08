import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CommandButton } from "@/components/CommandButton";
import { PushSetup } from "@/components/PushSetup";
import { DoorIcon, MotionIcon, PlugIcon, ShieldIcon, ShieldOffIcon, SirenIcon, CameraIcon } from "@/components/icons";
import { MODE_INFO, eventLabel, isOnline, publicVapidKey, type AlarmEvent, type AlarmState } from "@/lib/alarm";
import { ago, when } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const TONE = {
  off: "bg-surface text-ink",
  wait: "bg-accent-soft text-ink",
  on: "bg-accent text-on-accent",
  alert: "bg-danger text-white alarm-pulse",
} as const;

export default async function InicioPage() {
  const db = await createClient();
  const [{ data: st }, { data: events }, { data: pending }, keys] = await Promise.all([
    db.from("alarm_state").select("*").eq("id", 1).single(),
    db.from("alarm_events").select("id, at, kind, detail, by, media").order("at", { ascending: false }).limit(6),
    db
      .from("alarm_commands")
      .select("id, action, created_at, delivered_at, created_by")
      .is("done_at", null)
      .gt("created_at", new Date(Date.now() - 2 * 60_000).toISOString())
      .order("id", { ascending: false }),
    publicVapidKey(),
  ]);
  const s = st as AlarmState | null;
  const mode = s?.mode ?? "disarmed";
  const info = MODE_INFO[mode];
  const online = isOnline(s?.last_seen ?? null);
  const neverSeen = !s?.last_seen;
  const armedLike = mode !== "disarmed";
  const pendingArm = (pending ?? []).find((c) => c.action === "arm" || c.action === "disarm");

  let photo: string | null = null;
  if (s?.last_media) {
    const { data } = await createAdminClient().storage.from("alarm-media").createSignedUrl(s.last_media, 3600);
    photo = data?.signedUrl ?? null;
  }
  const sensors = s?.sensors ?? {};

  return (
    <div>
      <AutoRefresh />
      <h1 className="sr-only">Alarma</h1>

      {/* Estado */}
      <section className={`panel overflow-hidden p-6 text-center ${TONE[info.tone]}`} aria-live="polite">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-black/10">
          {armedLike ? <ShieldIcon size={34} /> : <ShieldOffIcon size={34} />}
        </span>
        <p className="mt-3 text-3xl font-bold tracking-tight">{info.label}</p>
        <p className="mt-1 text-[15px] opacity-85">{info.hint}</p>
        {s?.changed_by && (
          <p className="mt-1 text-sm opacity-75">
            {s.changed_by} · {when(s.mode_since)}
          </p>
        )}
      </section>

      {/* Conexión */}
      {neverSeen ? (
        <p className="mt-3 rounded-xl bg-accent-soft p-3 text-sm">
          El equipo del trastero aún no se ha conectado. Prepara la Raspberry Pi con la guía de{" "}
          <Link href="/ajustes" className="font-semibold underline">Ajustes</Link>.
        </p>
      ) : !online ? (
        <p className="mt-3 rounded-xl bg-danger/10 p-3 text-sm text-danger">
          El trastero no está conectado (última señal {ago(s!.last_seen!)}). Si estaba armada, sigue vigilando y sonará igual; las
          órdenes se aplicarán cuando vuelva la conexión.
        </p>
      ) : null}

      {/* Acción principal */}
      <div className="mt-4 grid gap-2">
        {mode === "alarm" || s?.siren_on ? (
          <CommandButton action="siren_off" className="btn min-h-14 w-full bg-danger text-lg">
            <SirenIcon size={22} /> Parar sirena
          </CommandButton>
        ) : null}
        {pendingArm ? (
          <button type="button" className="btn min-h-14 w-full text-lg" disabled>
            {pendingArm.action === "arm" ? "Armando" : "Desarmando"}: enviando al trastero…
          </button>
        ) : armedLike ? (
          <CommandButton action="disarm" className="btn min-h-14 w-full text-lg">
            <ShieldOffIcon size={22} /> Desarmar
          </CommandButton>
        ) : (
          <CommandButton action="arm" className="btn min-h-14 w-full text-lg" disabled={sensors.door === "open"}>
            <ShieldIcon size={22} /> Armar
          </CommandButton>
        )}
        {!armedLike && sensors.door === "open" && <p className="text-center text-sm text-muted">Cierra la puerta para poder armar.</p>}
      </div>

      <PushSetup publicKey={keys} compact />

      {/* Sensores */}
      <section className="mt-6" aria-label="Sensores">
        <h2 className="text-lg font-bold">Sensores</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Sensor icon={<DoorIcon size={20} />} label="Puerta" value={sensors.door === "open" ? "Abierta" : sensors.door === "closed" ? "Cerrada" : "—"} alert={sensors.door === "open"} />
          <Sensor icon={<MotionIcon size={20} />} label="Movimiento" value={sensors.motion ? "Detectado" : sensors.motion === false ? "Sin movimiento" : "—"} alert={!!sensors.motion} />
          <Sensor icon={<SirenIcon size={20} />} label="Sabotaje" value={sensors.tamper ? "¡Abierto!" : sensors.tamper === false ? "Correcto" : "—"} alert={!!sensors.tamper} />
          <Sensor
            icon={<PlugIcon size={20} />}
            label="Corriente"
            value={s?.on_battery == null ? "—" : s.on_battery ? `Batería${s.battery_pct != null ? ` ${s.battery_pct} %` : ""}` : `Red${s.battery_pct != null ? ` · bat. ${s.battery_pct} %` : ""}`}
            alert={!!s?.on_battery}
          />
        </div>
        {s?.last_seen && online && (
          <p className="mt-2 text-xs text-muted">
            Conectado · última señal {ago(s.last_seen)}
            {s.simulated ? " · modo simulación" : ""}
          </p>
        )}
      </section>

      {/* Cámara */}
      <section className="panel mt-6 overflow-hidden" aria-label="Cámara">
        <div className="flex items-center justify-between gap-2 p-4">
          <h2 className="text-lg font-bold">Cámara</h2>
          <CommandButton action="snapshot" disabled={!online}>
            <CameraIcon size={18} /> Hacer foto
          </CommandButton>
        </div>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Última foto del trastero" className="aspect-video w-full bg-hover object-cover" />
        ) : (
          <p className="px-4 pb-4 text-sm text-muted">Aún no hay fotos. Se guardan solas al saltar la alarma, o pulsa «Hacer foto».</p>
        )}
      </section>

      {/* Últimos eventos */}
      <section className="mt-6" aria-label="Últimos eventos">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold">Últimos eventos</h2>
          <Link href="/historial" className="text-sm font-medium text-accent">Ver todo</Link>
        </div>
        {(events ?? []).length === 0 ? (
          <p className="panel mt-2 p-4 text-sm text-muted">Sin eventos todavía.</p>
        ) : (
          <ol className="panel mt-2 divide-y divide-line">
            {(events as AlarmEvent[]).map((e) => (
              <li key={e.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="font-medium">{eventLabel(e.kind)}</span>
                  {e.by && <span className="text-sm text-muted"> · {e.by}</span>}
                  {e.media.length > 0 && <span className="text-sm text-muted"> · 📷 {e.media.length}</span>}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-muted">{when(e.at)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Sensor({ icon, label, value, alert }: { icon: React.ReactNode; label: string; value: string; alert: boolean }) {
  return (
    <div className={`panel flex items-center gap-3 p-3 ${alert ? "border-danger/50" : ""}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${alert ? "bg-danger/15 text-danger" : "bg-hover text-muted"}`}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs text-muted">{label}</span>
        <span className={`block truncate font-semibold ${alert ? "text-danger" : ""}`}>{value}</span>
      </span>
    </div>
  );
}
