import * as React from "react";
import { createPortal } from "react-dom";
import { Pencil } from "lucide-react";
import {
  MEDIO_COMISION_LABEL,
  conNetoEditado,
  porcentajeReal,
  type LineaComision,
} from "@/lib/comisiones-medios";
import { cn } from "@/lib/utils";

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

// Ventana compacta antes de confirmar un cobro con un medio que tiene costo: muestra cuánto descuenta el medio
// de pago y cuánto se recibe realmente. El neto se puede editar (cambia solo el costo real de ESTE cobro:
// no toca el precio del servicio ni el porcentaje de Configuración → Medios de pago).
export function ComisionMedioDialog({
  lineas,
  confirmando = false,
  onConfirm,
  onCancel,
}: {
  lineas: LineaComision[];
  confirmando?: boolean;
  onConfirm: (lineas: LineaComision[]) => void;
  onCancel: () => void;
}) {
  const [items, setItems] = React.useState<LineaComision[]>(lineas);
  const [editando, setEditando] = React.useState<number | null>(null);
  const [texto, setTexto] = React.useState("");

  React.useEffect(() => {
    setItems(lineas);
    setEditando(null);
  }, [lineas]);

  function abrirLapiz(i: number) {
    setEditando(i);
    setTexto(String(Math.round(items[i].neto * 100) / 100).replace(".", ","));
  }

  function aplicar(i: number) {
    const n = Number(texto.replace(/\./g, "").replace(",", "."));
    if (Number.isFinite(n) && texto.trim() !== "") {
      setItems((cur) => cur.map((l, k) => (k === i ? conNetoEditado(l, n) : l)));
    }
    setEditando(null);
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="cj-tarjeta w-full max-w-sm overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cj-linea border-b px-5 py-3.5">
          <h3 className="cj-texto text-sm font-semibold">Costo por cobro del medio de pago</h3>
          <p className="cj-suave mt-0.5 text-[12.5px] leading-snug">
            Revisá cuánto recibe el negocio antes de confirmar.
          </p>
        </div>
        <div className="cj-linea divide-y divide-current/10 px-5">
          {items.map((l, i) => {
            const pct = l.editado ? porcentajeReal(l.base, l.comision) : l.pctConfigurado;
            return (
              <div key={`${l.method}-${i}`} className="space-y-1.5 py-3 text-sm">
                <div className="cj-texto text-[13px] font-semibold">
                  {MEDIO_COMISION_LABEL[l.method]}
                </div>
                <div className="flex items-center justify-between">
                  <span className="cj-suave">Importe cobrado</span>
                  <span className="cj-texto tabular-nums">{money(l.base)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="cj-suave">
                    Costo por cobro ({String(pct).replace(".", ",")}%)
                    {l.editado ? " · ajustado" : ""}
                  </span>
                  <span className="cj-amarillo tabular-nums">−{money(l.comision)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="cj-suave">Importe neto</span>
                  {editando === i ? (
                    <input
                      autoFocus
                      inputMode="decimal"
                      value={texto}
                      onChange={(e) => setTexto(e.target.value.replace(/[^0-9.,]/g, ""))}
                      onBlur={() => aplicar(i)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") aplicar(i);
                        if (e.key === "Escape") setEditando(null);
                      }}
                      className="cj-texto w-28 rounded-lg bg-transparent px-2 py-1 text-right text-base font-bold tabular-nums ring-1 ring-current/30 focus:outline-none"
                      aria-label="Importe neto"
                    />
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <span className={cn("text-base font-bold tabular-nums", "cj-verde")}>
                        {money(l.neto)}
                      </span>
                      <button
                        type="button"
                        onClick={() => abrirLapiz(i)}
                        aria-label="Modificar el importe neto"
                        className="cj-suave grid h-7 w-7 place-items-center rounded-full ring-1 ring-current/20"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="space-y-2 px-5 py-4">
          <button
            type="button"
            disabled={confirmando}
            className="h-11 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-sm font-bold text-white disabled:opacity-50"
            onClick={() => onConfirm(items)}
          >
            Confirmar cobro
          </button>
          <button
            type="button"
            className="cj-suave h-9 w-full text-sm font-medium"
            onClick={onCancel}
          >
            Volver
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
