import { Check, Gift } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { descripcionRecompensa, etiquetaCorta, ordinal, type Diseno, type RecompensaConfig } from "@/lib/fidelizacion";

/**
 * La tarjeta de sellos tal como la ve el cliente (misma en la ficha, la vista previa, Caja y la página pública).
 * Cada recompensa se ve en la casilla de su visita: lista para usar, ya usada o pendiente.
 */
export function TarjetaSellos({
  nombre,
  visitas,
  marcados,
  recompensas,
  listas = [],
  usadas = [],
  linea,
  diseno,
  logo,
  compacta = false,
  className,
}: {
  nombre: string;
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
  className?: string;
}) {
  const color = /^#[0-9a-f]{6}$/i.test(diseno?.color ?? "") ? diseno!.color! : "#7c3aed";
  const claro = diseno?.fondo === "claro";
  const titulo = diseno?.nombre?.trim() || nombre;
  const conLogo = diseno?.logo !== false && !!logo;
  const suave = claro ? "text-[#5b5670]" : "text-white/60";
  const enVisita = new Map(recompensas.map((r) => [r.visita, r]));
  const ordenadas = [...recompensas].sort((a, b) => a.visita - b.visita);
  return (
    <div
      className={cn("rounded-3xl p-4 text-left shadow-[0_20px_50px_-30px_rgba(0,0,0,0.6)] sm:p-5", claro ? "bg-[#f6f3ff] text-[#17141f]" : "bg-[#17141f] text-white", className)}
      style={{ "--fid": color } as CSSProperties}
    >
      <div className="flex items-start gap-3">
        {conLogo ? <img src={logo!} alt="" className="size-10 shrink-0 rounded-xl object-cover" /> : null}
        <div className="min-w-0 flex-1">
          <div className={cn("truncate font-extrabold uppercase tracking-wide", compacta ? "text-base" : "text-lg sm:text-xl")}>{titulo}</div>
          <div className={cn("text-xs", suave)}>{diseno?.lema?.trim() || "Tarjeta de fidelización"}</div>
        </div>
        <div className={cn("shrink-0 font-extrabold text-[var(--fid)]", compacta ? "text-xl" : "text-2xl")}>
          {marcados}/{visitas}
        </div>
      </div>
      <div className={cn("mt-3 grid", visitas > 8 ? "grid-cols-5" : "grid-cols-4", compacta ? "gap-1.5" : "gap-2")}>
        {Array.from({ length: visitas }, (_, i) => {
          const n = i + 1;
          const lleno = n <= marcados;
          const r = enVisita.get(n);
          const lista = listas.includes(n);
          const usada = usadas.includes(n);
          return (
            <div
              key={n}
              title={r ? `${ordinal(n)}: ${descripcionRecompensa(r)}` : undefined}
              className={cn(
                "relative grid place-items-center rounded-xl border text-center font-extrabold leading-none",
                compacta ? "h-9 text-[10px]" : "h-12 text-xs",
                lleno
                  ? "border-[var(--fid)] bg-[var(--fid)] text-white"
                  : lista
                    ? "animate-pulse border-emerald-400 bg-emerald-400/15 text-emerald-400"
                    : r
                      ? "border-[var(--fid)] border-dashed text-[var(--fid)]"
                      : claro
                        ? "border-[#ddd6fe] bg-white text-[#5b5670]/60"
                        : "border-white/12 bg-white/[0.06] text-white/35",
              )}
            >
              {lleno ? <Check className="size-4" strokeWidth={3} /> : r ? (r.tipo === "producto" || r.tipo === "otro" ? <Gift className="size-4" /> : etiquetaCorta(r)) : n}
              {r && (lleno || usada) ? <Gift className={cn("absolute -right-1 -top-1 rounded-full p-0.5", compacta ? "size-3.5" : "size-4", usada ? "bg-white/80 text-[#17141f]" : "bg-[var(--fid)] text-white")} /> : null}
            </div>
          );
        })}
      </div>
      <div className={cn("mt-3 space-y-1 border-t pt-2.5", claro ? "border-[#ddd6fe]" : "border-white/10")}>
        {ordenadas.map((r) => {
          const lista = listas.includes(r.visita);
          const usada = usadas.includes(r.visita);
          return (
            <div key={r.visita} className="flex items-baseline justify-between gap-3">
              <span className={cn("min-w-0 truncate font-bold", compacta ? "text-sm" : "text-base")}>
                {ordinal(r.visita)}: {descripcionRecompensa(r)}
              </span>
              <span className={cn("shrink-0 text-xs font-semibold", lista ? "text-emerald-400" : usada ? suave : "text-[var(--fid)]")}>
                {lista ? "Disponible" : usada ? "Usada" : r.visita === visitas ? "Final" : ""}
              </span>
            </div>
          );
        })}
        {linea ? <div className="pt-0.5 text-sm text-[var(--fid)]">{linea}</div> : null}
      </div>
    </div>
  );
}
