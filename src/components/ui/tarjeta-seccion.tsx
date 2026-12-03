import * as React from "react";

// Tarjeta de sección: encabezado con ícono, título y descripción; contenido debajo.
export function TarjetaSeccion({
  icon: Icono,
  titulo,
  descripcion,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  titulo: string;
  descripcion?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
      <div className="flex items-center gap-3 bg-white/[0.06] px-3.5 py-2.5">
        <Icono className="h-5 w-5 shrink-0 text-violet-300" />
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/80">{titulo}</div>
          {descripcion ? <div className="text-xs text-white/55">{descripcion}</div> : null}
        </div>
      </div>
      <div className="px-3.5 py-1">{children}</div>
    </section>
  );
}
