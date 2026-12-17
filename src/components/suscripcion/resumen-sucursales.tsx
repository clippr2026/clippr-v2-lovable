import { PLANES, fechaCorta, type Suscripcion } from "@/lib/suscripcion-admin";

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

/** Plan y precio de cada sucursal (según sus integrantes), descuento y total mensual. Lo usan Mi suscripción, el pago y el Panel Clippr. */
export function ResumenSucursales({ sus, sinCargo }: { sus: Suscripcion; sinCargo?: boolean }) {
  return (
    <div>
      {sus.detalle.map((d, i) => (
        <div key={d.id ?? `r${i}`} className="flex items-start justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-white">{d.nombre}</div>
            <div className="text-sm text-white/60">
              Plan {PLANES[d.plan]} · {d.reservado ? "para tu próxima sucursal" : `${d.integrantes} ${d.integrantes === 1 ? "integrante" : "integrantes"}`}
            </div>
            {d.excede ? <div className="text-xs text-amber-300/90">Tiene más integrantes de los que permite su plan</div> : null}
            {d.nueva ? <div className="text-xs text-emerald-300/90">Sucursal nueva: sin cargo hasta el {fechaCorta(sus.vence)}</div> : null}
          </div>
          <div className="shrink-0 text-right text-base font-semibold tabular-nums text-white">
            {pesos(d.precio)}
            {sus.precio_especial != null ? <div className="text-xs font-normal text-white/50">precio especial</div> : null}
          </div>
        </div>
      ))}
      {sus.descuento > 0 ? (
        <div className="flex justify-between border-t border-white/10 py-2.5 text-sm text-white/70">
          <span>Descuento</span>
          <span className="tabular-nums">− {pesos(sus.descuento)}</span>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between border-t border-white/10 py-2.5">
        <span className="text-sm text-white/70">Total mensual</span>
        {sinCargo ? (
          <span className="text-right">
            <span className="mr-2 text-sm tabular-nums text-white/45 line-through">{pesos(sus.monto_mensual)}</span>
            <span className="font-display text-xl font-bold tabular-nums text-emerald-300">{pesos(0)}</span>
          </span>
        ) : (
          <span className="font-display text-xl font-bold tabular-nums text-white">{pesos(sus.monto_mensual)}</span>
        )}
      </div>
    </div>
  );
}

/** Los tres planes con su precio por sucursal; resalta los que usa el negocio. */
export function TablaPlanes({ sus }: { sus: Suscripcion }) {
  const p = sus.planes;
  const filas = [
    { clave: "individual" as const, det: `${p.individual.max} integrante` },
    { clave: "equipo" as const, det: `Hasta ${p.equipo.max} integrantes, incluido el dueño` },
    { clave: "negocio" as const, det: "Integrantes ilimitados" },
  ];
  const usados = new Set(sus.detalle.map((d) => d.plan));
  return (
    <div className="space-y-2">
      {filas.map((f) => (
        <div
          key={f.clave}
          className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 ${usados.has(f.clave) ? "border-violet-400/60 bg-violet-500/10" : "border-white/10 bg-white/[0.03]"}`}
        >
          <div className="min-w-0">
            <div className="text-base font-semibold text-white">{PLANES[f.clave]}</div>
            <div className="text-sm text-white/60">{f.det}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-base font-semibold tabular-nums text-white">{pesos(p[f.clave].precio)}</div>
            <div className="text-xs text-white/50">por sucursal / mes</div>
          </div>
        </div>
      ))}
      <p className="text-sm text-white/60">
        Cada sucursal tiene su plan según cuántos integrantes necesita. Podés cambiarlo cuando quieras con «Cambiar planes»; abonás todas en un único pago mensual.
      </p>
    </div>
  );
}
