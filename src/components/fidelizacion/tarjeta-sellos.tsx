import { Check, Gift } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { descripcionRecompensa, etiquetaCorta, ordinal, proximaRecompensa, type Diseno, type RecompensaConfig } from "@/lib/fidelizacion";
import { estiloTarjeta, type EstiloTarjeta } from "@/lib/fidelizacion-disenos";

/**
 * La tarjeta de sellos tal como la ve el cliente (misma en la ficha, la vista previa, Caja y la página pública).
 * Cada recompensa se ve en la casilla de su visita: lista para usar, ya usada o pendiente.
 * Los colores van en style: la tarjeta se ve igual en el modo claro y en el oscuro de la app.
 */
export function TarjetaSellos({
  nombre,
  sucursal,
  visitas,
  marcados,
  recompensas,
  listas = [],
  usadas = [],
  linea,
  diseno,
  logo,
  compacta = false,
  estilo: estiloForzado,
  className,
}: {
  nombre: string;
  /** De qué sucursal es la tarjeta (solo cuando el negocio tiene más de una). */
  sucursal?: string | null;
  visitas: number;
  marcados: number;
  recompensas: RecompensaConfig[];
  /** Visitas cuya recompensa está disponible para usar. */
  listas?: number[];
  /** Visitas de esta tarjeta cuya recompensa ya se usó. */
  usadas?: number[];
  linea?: string;
  diseno?: Diseno;
  logo?: string | null;
  compacta?: boolean;
  /** Para mostrar un diseño distinto del guardado (selector de diseños). */
  estilo?: EstiloTarjeta;
  className?: string;
}) {
  const e = estiloForzado ?? estiloTarjeta(diseno);
  const titulo = diseno?.nombre?.trim() || nombre;
  const lema = diseno?.lema?.trim();
  const conLogo = diseno?.logo !== false && !!logo;
  const enVisita = new Map(recompensas.map((r) => [r.visita, r]));
  const ordenadas = [...recompensas].sort((a, b) => a.visita - b.visita);
  const fuenteTitulo = e.titulo === "serif" ? "font-serif font-bold" : e.titulo === "espaciado" ? "font-semibold uppercase tracking-[0.18em]" : "font-extrabold uppercase tracking-wide";
  const forma =
    e.forma === "circulo" ? "aspect-square rounded-full" : e.forma === "pildora" ? cn("rounded-full", compacta ? "h-8" : "h-11") : cn("rounded-xl", compacta ? "h-9" : "h-12");

  return (
    <div
      className={cn("rounded-3xl border p-4 text-left sm:p-5", className)}
      style={{ background: e.fondoCss, borderColor: e.borde, boxShadow: e.sombra, color: e.texto } as CSSProperties}
    >
      <div className="flex items-center gap-3">
        {conLogo ? (
          <img src={logo!} alt="" className={cn("shrink-0 rounded-xl object-cover", compacta ? "size-9" : "size-10")} />
        ) : (
          <Gift className={cn("shrink-0", compacta ? "size-5" : "size-6")} style={{ color: e.acento }} />
        )}
        <div className="min-w-0 flex-1">
          <div className={cn("truncate leading-tight", fuenteTitulo, compacta ? "text-base" : "text-lg sm:text-xl")}>{titulo}</div>
          {sucursal ? (
            <div className="truncate text-xs font-semibold" style={{ color: e.suave }}>
              {sucursal}
            </div>
          ) : null}
          {lema ? (
            <div className="truncate text-xs" style={{ color: e.suave }}>
              {lema}
            </div>
          ) : null}
        </div>
        <div className="shrink-0 text-right leading-none">
          <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: e.suave }}>
            Visitas
          </div>
          <div className={cn("mt-1 font-extrabold", compacta ? "text-xl" : "text-2xl")} style={{ color: e.texto }}>
            {marcados}/{visitas}
          </div>
        </div>
      </div>

      <div className={cn("mt-4 grid", visitas > 8 ? "grid-cols-5" : "grid-cols-4", compacta ? "gap-1.5" : "gap-2")}>
        {Array.from({ length: visitas }, (_, i) => {
          const n = i + 1;
          const lleno = n <= marcados;
          const r = enVisita.get(n);
          const lista = listas.includes(n);
          const usada = usadas.includes(n);
          const estiloCasilla: CSSProperties = lleno
            ? { background: e.lleno.fondo, color: e.lleno.texto, borderColor: "transparent", boxShadow: e.lleno.sombra }
            : lista
              ? { borderColor: e.disponible, color: e.disponible, background: "transparent" }
              : r
                ? { borderColor: e.acento, color: e.acento, background: "transparent", borderStyle: "dashed" }
                : { background: e.vacio.fondo, borderColor: e.vacio.borde, color: e.vacio.texto };
          return (
            <div
              key={n}
              title={r ? `${ordinal(n)}: ${descripcionRecompensa(r)}` : undefined}
              className={cn(
                "relative grid place-items-center border-[1.5px] text-center font-extrabold leading-none",
                forma,
                compacta ? "text-[10px]" : "text-xs",
                lista && "animate-pulse",
              )}
              style={estiloCasilla}
            >
              {lleno ? (
                <Check className={compacta ? "size-3.5" : "size-4"} strokeWidth={3} />
              ) : r ? (
                r.tipo === "producto" || r.tipo === "otro" || r.visita === visitas ? (
                  <Gift className={compacta ? "size-3.5" : "size-4"} />
                ) : (
                  etiquetaCorta(r)
                )
              ) : (
                n
              )}
              {r && (lleno || usada) ? (
                <Gift
                  className={cn("absolute -right-1 -top-1 rounded-full p-0.5", compacta ? "size-3.5" : "size-4")}
                  style={usada ? { background: "rgba(255,255,255,0.85)", color: "#17141f" } : { background: e.acento, color: e.fondo === "claro" ? "#ffffff" : "#17141f" }}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-4 space-y-1.5 border-t pt-3" style={{ borderColor: e.linea }}>
        <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: e.suave }}>
          {ordenadas.length > 1 ? "Tus recompensas" : "Tu recompensa"}
        </div>
        {ordenadas.map((r) => {
          const lista = listas.includes(r.visita);
          const usada = usadas.includes(r.visita);
          return (
            <div key={r.visita} className="flex items-baseline justify-between gap-3">
              <span className={cn("min-w-0 font-bold leading-snug", compacta ? "text-sm" : "text-base")}>
                {ordinal(r.visita)} · {descripcionRecompensa(r)}
              </span>
              {lista || usada ? (
                <span className="shrink-0 text-xs font-semibold" style={{ color: lista ? e.disponible : e.suave }}>
                  {lista ? "Disponible" : "Usada"}
                </span>
              ) : null}
            </div>
          );
        })}
        {linea ? (
          <div className="pt-0.5 text-sm" style={{ color: e.acento }}>
            {linea}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Próxima recompensa con su avance, con los colores de la tarjeta (la ve el cliente). */
export function ProximaRecompensa({ sellos, visitas, recompensas, diseno }: { sellos: number; visitas: number; recompensas: RecompensaConfig[]; diseno?: Diseno }) {
  const p = proximaRecompensa(sellos, visitas, recompensas);
  if (!p) return null;
  const e = estiloTarjeta(diseno);
  return (
    <div className="rounded-3xl border p-4 sm:p-5" style={{ background: e.fondoCss, borderColor: e.borde, color: e.texto }}>
      <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: e.suave }}>
        Próxima recompensa
      </div>
      <div className="mt-1 text-xl font-bold leading-tight">{descripcionRecompensa(p.recompensa)}</div>
      <div className="mt-3 h-2 overflow-hidden rounded-full" style={{ background: e.linea }}>
        <div className="h-full rounded-full" style={{ background: e.acento, width: `${(100 * sellos) / (p.recompensa.visita - 1)}%` }} />
      </div>
      <div className="mt-2.5 text-base font-semibold leading-snug" style={{ color: e.acento }}>
        ¡Te {p.faltan === 1 ? "falta 1 visita" : `faltan ${p.faltan} visitas`} para desbloquear tu recompensa!
      </div>
    </div>
  );
}
