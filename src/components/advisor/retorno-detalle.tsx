import * as React from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { ComoSeCalcula } from "@/components/advisor/como-se-calcula";
import { RetornoLista } from "@/components/advisor/retorno-lista";
import type { RegresoNuevos } from "@/components/clientes/grupo-cliente";
import { textoRegreso } from "@/lib/clientes-explicacion";
import { DIAS_PLAZO, DIAS_REGRESO } from "@/lib/estadisticas";
import type { EstadoRetorno } from "@/lib/retorno-lista";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString("es-AR");

/** De cada 100 clientes nuevos, cuántos vuelven; cada categoría abre su listado. La explicación queda en «¿Cómo se calcula?». */
export function RetornoDetalle({ regreso, hoy }: { regreso: RegresoNuevos; hoy: string }) {
  const [lista, setLista] = React.useState<EstadoRetorno | null>(null);
  const { valor, detalle } = textoRegreso(regreso, hoy);
  const medible = valor !== "—";
  const desde = regreso.desde ? regreso.desde.split("-").reverse().join("/") : null;
  const filas: Array<{ estado: EstadoRetorno; label: string; cantidad: number; punto: string; texto: string }> = [
    { estado: "volvio", label: `Volvieron en ${DIAS_PLAZO} días`, cantidad: regreso.volvieron, punto: "bg-emerald-500", texto: "cj-verde" },
    { estado: "no_volvio", label: `No volvieron en ${DIAS_PLAZO} días`, cantidad: regreso.evaluables - regreso.volvieron, punto: "bg-red-500", texto: "cj-rojo" },
    { estado: "en_evaluacion", label: "En evaluación", cantidad: regreso.en_plazo, punto: "bg-amber-400", texto: "text-amber-300 [html.modo-claro_&]:text-amber-700" },
  ];
  if (lista) return <RetornoLista estado={lista} titulo={filas.find((f) => f.estado === lista)!.label} onVolver={() => setLista(null)} />;
  return (
    <ComoSeCalcula
      pasos={[
        {
          clave: "tasa",
          titulo: "Tasa de retorno",
          texto: `Se analizan los clientes que tuvieron su primera atención en los últimos ${DIAS_REGRESO} días. Solo se consideran los que ya cumplieron ${DIAS_PLAZO} días desde esa primera visita, y se mide cuántos regresaron dentro de ese plazo.`,
          ejemplo: regreso.evaluables > 0 ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)}.` : null,
        },
        {
          clave: "grupos",
          titulo: "En evaluación",
          texto: `Son los que vinieron por primera vez hace ${DIAS_PLAZO} días o menos. Todavía no entran en el porcentaje, aunque algunos ya hayan vuelto. Tocá una categoría para ver sus clientes.`,
          nota: `No se cuentan los primeros 60 días de uso de Clippr en la sucursal, porque ahí no se sabe quién ya era cliente${desde ? `: acá se mide desde el ${desde}` : ""}. Se actualiza todos los días y no cambia con el mes elegido.`,
        },
      ]}
    >
      <div className="space-y-2.5">
        <div data-guia="tasa" className="cj-tarjeta p-3.5">
          <RefreshCw className="cj-violeta size-5" />
          <div className="cj-suave mt-2 text-[13px]">Tasa de retorno</div>
          <div className="cj-texto text-[30px] font-bold leading-tight tabular-nums">{valor}</div>
          <div className="cj-suave text-[13px]">{medible ? `${n(regreso.volvieron)} de ${n(regreso.evaluables)} clientes volvieron dentro de los primeros ${DIAS_PLAZO} días.` : detalle}</div>
          {medible && (
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-violet-500/10">
              <div className="h-full rounded-full bg-violet-500" style={{ width: `${(regreso.volvieron / regreso.evaluables) * 100}%` }} />
            </div>
          )}
        </div>
        <div data-guia="grupos" className="cj-tarjeta px-3.5 py-2">
          {filas.map((f) => (
            <button
              type="button"
              key={f.estado}
              disabled={f.cantidad === 0}
              onClick={() => setLista(f.estado)}
              className="flex min-h-11 w-full touch-manipulation items-center gap-2.5 py-2 text-left text-sm"
            >
              <span className={cn("size-2.5 shrink-0 rounded-full", f.punto)} />
              <span className="cj-texto min-w-0 flex-1 font-semibold">{f.label}</span>
              <b className={cn("text-[17px] tabular-nums", f.texto)}>{n(f.cantidad)}</b>
              <ChevronRight className={cn("cj-suave size-4 shrink-0", f.cantidad === 0 && "invisible")} />
            </button>
          ))}
          <div className="cj-linea flex items-center justify-between gap-3 border-t py-2.5">
            <span className="cj-suave text-sm">Total de clientes nuevos</span>
            <b className="cj-texto mr-[26px] text-[17px] tabular-nums">{n(regreso.nuevos)}</b>
          </div>
        </div>
      </div>
    </ComoSeCalcula>
  );
}
