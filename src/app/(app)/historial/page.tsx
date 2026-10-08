import { BackNav } from "@/components/BackNav";
import { eventLabel, EVENT_INFO, type AlarmEvent } from "@/lib/alarm";
import { madridDay, hhmm } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const dayTitle = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Historial de eventos (últimos 200) con sus fotos y vídeos. */
export default async function HistorialPage() {
  const db = await createClient();
  const { data } = await db.from("alarm_events").select("id, at, kind, detail, by, media").order("at", { ascending: false }).limit(200);
  const events = (data ?? []) as AlarmEvent[];

  const paths = events.flatMap((e) => e.media);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await createAdminClient().storage.from("alarm-media").createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  const byDay = new Map<string, AlarmEvent[]>();
  for (const e of events) {
    const d = madridDay(e.at);
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }

  return (
    <div>
      <BackNav />
      <h1 className="page-title">Historial</h1>
      {events.length === 0 && <p className="panel mt-4 p-5 text-muted">Sin eventos todavía.</p>}
      {[...byDay.entries()].map(([day, list]) => (
        <section key={day} className="mt-6" aria-label={dayTitle(day)}>
          <h2 className="text-sm font-semibold capitalize text-muted">{dayTitle(day)}</h2>
          <ol className="panel mt-2 divide-y divide-line">
            {list.map((e) => {
              const important = EVENT_INFO[e.kind]?.important;
              return (
                <li key={e.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={`font-semibold ${important ? "text-danger" : ""}`}>
                      {eventLabel(e.kind)}
                      {e.by && <span className="font-normal text-muted"> · {e.by}</span>}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums text-muted">{hhmm(e.at)}</span>
                  </div>
                  {e.detail && <p className="mt-0.5 text-sm text-muted">{e.detail}</p>}
                  {e.media.length > 0 && (
                    <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                      {e.media.map((m) =>
                        urls.get(m) ? (
                          m.endsWith(".mp4") ? (
                            <video key={m} src={urls.get(m)} controls preload="none" className="h-32 shrink-0 rounded-xl bg-hover" />
                          ) : (
                            <a key={m} href={urls.get(m)} target="_blank" rel="noreferrer" className="shrink-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={urls.get(m)} alt={`Foto: ${eventLabel(e.kind)}`} className="h-32 rounded-xl bg-hover object-cover" loading="lazy" />
                            </a>
                          )
                        ) : null,
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
