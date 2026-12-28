import { RefreshCw } from "lucide-react";
import { ComoSeCalcula } from "@/components/advisor/como-se-calcula";
import type { RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { textoRegreso } from "@/lib/clientes-explicacion";
import { DIAS_PLAZO, DIAS_REGRESO } from "@/lib/estadisticas";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("es-AR");

/** De cada 100 clientes nuevos, cuántos vuelven. La explicación queda en «¿Cómo se calcula?». */
export function RetornoDetalle({ regreso, hoy }: { regreso: RegresoNuevos; hoy: string }) {
  const { valor, detalle } = textoRegreso(regreso, hoy);
  const medible = valor !== "—";
  const filas = [
    { label: "Volvieron", cantidad: regreso.volvieron, punto: "bg-emerald-500", texto: "cj-verde" },
    { label: `No volvieron en ${DIAS_PLAZO} días`, cantidad: regreso.evaluables - regreso.volvieron, punto: "bg-red-500", texto: "cj-rojo" },
    { label: "En período de evaluación", cantidad: regreso.en_plazo, punto: "bg-amber-400", texto: "text-amber-300 [html.modo-claro_&]:text-amber-700" },
  ];
  return (
    <ComoSeCalcula
      pasos={[
        {
          clave: "tasa",
          titulo: "Tasa de retorno",
          texto: `De los clientes nuevos que ya tuvieron ${DIAS_PLAZO} días completos para volver, cuántos volvieron dentro de ese plazo.`,
          ejemplo: regreso.evaluables > 0 ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)}.` : null,
        },
        {
          clave: "grupos",
          titulo: "A quiénes mira",
          texto: `A quienes vinieron por primera vez en los últimos ${DIAS_REGRESO} días. Los que vinieron hace ${DIAS_PLAZO} días o menos están en período de evaluación y todavía no entran en el porcentaje.`,
          nota: "Cuenta desde hoy, se actualiza todos los días y no cambia con el mes elegido. No se cuentan los primeros 60 días de uso de Clippr en la sucursal, porque ahí no se sabe quién ya era cliente. Es el mismo número que «Nuevos que volvieron» en Clientes.",
        },
      ]}
    >
      <div className="space-y-2.5">
        <div data-guia="tasa" className="cj-tarjeta p-3.5">
          <RefreshCw className="cj-violeta size-5" />
          <div className="cj-suave mt-2 text-[13px]">Tasa de retorno</div>
          <div className="cj-texto text-[30px] font-bold leading-tight tabular-nums">{valor}</div>
          <div className="cj-suave text-[13px]">{medible ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)} clientes evaluados` : detalle}</div>
          {medible && (
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-violet-500/10">
              <div className="h-full rounded-full bg-violet-500" style={{ width: `${(regreso.volvieron / regreso.evaluables) * 100}%` }} />
            </div>
          )}
        </div>
        <div data-guia="grupos" className="cj-tarjeta px-3.5 py-2">
          {filas.map((f) => (
            <div key={f.label} className="flex items-center gap-2.5 py-2 text-sm">
              <span className={cn("size-2.5 shrink-0 rounded-full", f.punto)} />
              <span className="cj-texto min-w-0 flex-1 font-semibold">{f.label}</span>
              <b className={cn("text-[17px] tabular-nums", f.texto)}>{n(f.cantidad)}</b>
            </div>
          ))}
          <div className="cj-linea flex items-center justify-between gap-3 border-t py-2.5">
            <span className="cj-suave text-sm">Total de clientes nuevos</span>
            <b className="cj-texto text-[17px] tabular-nums">{n(regreso.nuevos)}</b>
          </div>
        </div>
      </div>
    </ComoSeCalcula>
  );
}
