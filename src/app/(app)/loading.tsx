/** Esqueleto mientras el servidor prepara la página (mismo hueco que el contenido real, sin saltos). */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Cargando">
      <div className="skeleton h-[420px]" />
      <div className="mt-6 flex gap-1">
        <div className="skeleton h-11 w-28 rounded-full" />
        <div className="skeleton h-11 w-16 rounded-full" />
        <div className="skeleton h-11 w-20 rounded-full" />
      </div>
      <div className="skeleton mt-3 h-56" />
      <div className="skeleton mt-4 h-64" />
    </div>
  );
}
