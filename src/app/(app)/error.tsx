"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="panel p-5">
      <p className="font-semibold">Algo ha fallado al cargar esta pantalla.</p>
      <button type="button" className="btn mt-3" onClick={reset}>
        Reintentar
      </button>
    </div>
  );
}
