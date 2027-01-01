import * as React from "react";
import { X } from "lucide-react";
import { SelectClippr } from "@/components/ui/select-clippr";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const ANIOS_ATRAS = 60;

/** Elige solo mes y año (p. ej. «Experiencia desde»). Guarda el día 1 de ese mes, como fecha YYYY-MM-DD; nunca un mes futuro. */
export function MesAnioClippr({ value, onChange, etiqueta, botonClassName }: { value: string; onChange: (iso: string) => void; etiqueta: string; botonClassName?: string }) {
  const hoy = new Date();
  const anioHoy = hoy.getFullYear();
  const mesHoy = hoy.getMonth() + 1;
  const [anio, mes] = /^\d{4}-\d{2}/.test(value) ? [Number(value.slice(0, 4)), Number(value.slice(5, 7))] : [0, 0];
  const elegir = (a: number, m: number) => onChange(`${a}-${String(a === anioHoy ? Math.min(m, mesHoy) : m).padStart(2, "0")}-01`);
  const anios = Array.from({ length: ANIOS_ATRAS + 1 }, (_, i) => anioHoy - i);
  if (anio && !anios.includes(anio)) anios.push(anio);
  const meses = MESES.slice(0, anio === anioHoy ? mesHoy : 12);
  return (
    <div className="flex items-center gap-2">
      <SelectClippr
        className="flex-1"
        ariaLabel={`${etiqueta}: mes`}
        botonClassName={botonClassName}
        opciones={[...(mes ? [] : [{ id: "", label: "Mes" }]), ...meses.map((n, i) => ({ id: String(i + 1), label: n }))]}
        valor={mes ? String(mes) : ""}
        onChange={(v) => v && elegir(anio || anioHoy, Number(v))}
      />
      <SelectClippr
        className="flex-1"
        ariaLabel={`${etiqueta}: año`}
        botonClassName={botonClassName}
        opciones={[...(anio ? [] : [{ id: "", label: "Año" }]), ...anios.map((a) => ({ id: String(a), label: String(a) }))]}
        valor={anio ? String(anio) : ""}
        onChange={(v) => v && elegir(Number(v), mes || 1)}
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} aria-label={`${etiqueta}: borrar`} className="cj-suave grid h-9 w-9 shrink-0 place-items-center rounded-full">
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
