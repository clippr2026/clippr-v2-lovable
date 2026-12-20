import * as React from "react";
import { toast } from "sonner";
import { ArrowLeftRight, ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronRight, Loader2, Sparkles, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import { PantallaClientes } from "@/components/clientes/pantalla-clientes";
import { filtrarMovimientos, type FiltroMovimientos, type Movimiento } from "@/lib/finanzas";
import type { Socio } from "@/hooks/use-finanzas";
import { campoCls, diaBA, FilaDato, fechaHoraCorta, plata } from "./finanzas-ui";
import { cn } from "@/lib/utils";

const sb = supabase as any;

const METODOS: Record<string, string> = { cash: "Efectivo", transfer: "Transferencia", debit: "Débito", credit: "Crédito", sena: "Seña" };

function tonoMovimiento(m: Movimiento): "entrada" | "salida" | "neutro" {
  if (m.informativo || m.tipo === "traspaso") return "neutro";
  const d = m.dEfectivo + m.dBanco;
  return d > 0 ? "entrada" : d < 0 ? "salida" : "neutro";
}

const ICONO = {
  entrada: { Icono: ArrowDownLeft, fondo: "bg-emerald-400/15", color: "text-emerald-400" },
  salida: { Icono: ArrowUpRight, fondo: "bg-rose-400/15", color: "text-rose-400" },
  neutro: { Icono: ArrowLeftRight, fondo: "bg-violet-400/15", color: "text-violet-300" },
} as const;

/** Nombre de quien hizo el movimiento: una sola vez si quien lo realizó y quien lo recibió es la misma persona. */
function quienHizo(m: Movimiento, socio?: Socio | null): string | null {
  const nombres = [m.usuario, socio?.full_name].filter((x): x is string => !!x && !!x.trim());
  const unicos: string[] = [];
  for (const n of nombres) if (!unicos.some((u) => u.trim().split(" ")[0].toLowerCase() === n.trim().split(" ")[0].toLowerCase())) unicos.push(n);
  return unicos.length ? unicos.join(" · ") : null;
}

const tituloMovimiento = (m: Movimiento) =>
  m.profesional ? `${m.tipo === "adelanto" ? "Adelanto a" : "Liquidación a"} ${m.profesional}` : m.concepto;

/** Importe como se ve en la lista. */
function importeMovimiento(m: Movimiento): string {
  const importe = m.dEfectivo + m.dBanco;
  if (m.informativo) return plata(Math.abs(importe) || 0);
  if (tonoMovimiento(m) === "neutro") return plata(Math.abs(m.dEfectivo));
  return `${importe > 0 ? "+" : ""}${plata(importe)}`;
}

/** Lo que muestra la fila de un movimiento, para explicarlo con el ejemplo real. */
export function resumenMovimiento(m: Movimiento, socios: Socio[]) {
  const socio = m.partnerId ? socios.find((s) => s.user_id === m.partnerId) : null;
  return { titulo: tituloMovimiento(m), importe: importeMovimiento(m), quien: quienHizo(m, socio) };
}

/** Contenedor de la lista: una sola superficie con líneas divisorias en lugar de una tarjeta por movimiento. */
export function ListaMovimientos({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-white/10 overflow-hidden rounded-2xl bg-white/[0.04] px-3">{children}</div>;
}

export function FilaMovimiento({ m, socios, onAbrir, onAnular }: { m: Movimiento; socios: Socio[]; onAbrir?: () => void; onAnular?: () => void }) {
  const [confirmando, setConfirmando] = React.useState(false);
  // En la lista solo lo esencial; origen, cuenta, saldos y notas aparecen al desplegar el movimiento.
  const [abierto, setAbierto] = React.useState(false);
  const tono = tonoMovimiento(m);
  const { Icono, fondo, color } = ICONO[tono];
  const importe = m.dEfectivo + m.dBanco;
  const socio = m.partnerId ? socios.find((s) => s.user_id === m.partnerId) : null;
  const quien = quienHizo(m, socio);
  // Anulados y anulaciones van en gris; entradas en verde, salidas en rojo, internos neutros.
  const apagado = m.anulado || m.tipo === "anulacion";
  const colorImporte = apagado || tono === "neutro" ? "text-white/55" : tono === "entrada" ? "text-emerald-400" : "text-rose-400";
  return (
    <div className={cn("py-2.5", m.anulado && "opacity-60")}>
      <button type="button" onClick={onAbrir ?? (() => setAbierto((v) => !v))} className="flex w-full items-center gap-2.5 text-left">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", apagado ? "bg-white/10" : fondo)}>
          <Icono className={cn("size-3.5", apagado ? "text-white/50" : color)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm font-bold leading-snug text-white", m.anulado && "text-white/60")}>
            {tituloMovimiento(m)}
            {m.anulado && <span className="ml-1.5 rounded-full bg-white/10 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-white/60">Anulado</span>}
          </span>
          <span className="block text-xs text-white/55">{[fechaHoraCorta(m.at), quien].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className={cn("text-right text-sm font-bold tabular-nums", colorImporte, m.anulado && "line-through")}>
            {importeMovimiento(m)}
          </span>
          {onAbrir ? <ChevronRight className="size-4 text-white/40" /> : <ChevronDown className={cn("size-4 text-white/40 transition-transform", abierto && "rotate-180")} />}
        </span>
      </button>
      {abierto && !onAbrir && (
        <div className="mt-1.5 pl-[38px]">
          {m.profesional && <FilaDato etiqueta="Profesional" valor={m.profesional} />}
          {m.origen && <FilaDato etiqueta="Origen" valor={m.origen} />}
          {m.detalle && m.tipo !== "jornada" && <FilaDato etiqueta="Nota" valor={m.detalle} />}
          {m.usuario && <FilaDato etiqueta="Realizado por" valor={m.usuario} />}
          {m.informativo ? (
            <div className="text-xs text-white/50">Ya está en la caja del día: no se suma ni se resta otra vez.</div>
          ) : (
            <>
              <FilaDato etiqueta="Saldo anterior" valor={plata(m.saldoAntes)} />
              <FilaDato etiqueta="Nuevo saldo" valor={plata(m.saldoDespues)} fuerte />
            </>
          )}
          {m.anulable && onAnular && (
            confirmando ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-white/65">Se agrega un movimiento inverso.</span>
                <button type="button" onClick={() => { setConfirmando(false); onAnular(); }} className="rounded-full bg-rose-500/20 px-3 py-1.5 font-semibold text-rose-300">Confirmar anulación</button>
                <button type="button" onClick={() => setConfirmando(false)} className="px-2 py-1.5 font-semibold text-white/55">Cancelar</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmando(true)} className="mt-1.5 inline-flex items-center gap-1 py-1 text-xs font-semibold text-white/55">
                <Undo2 className="size-3.5" /> Anular
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

const DIAS_POR_TANDA = 30;
const PERIODOS = [
  { v: "recientes", l: "Últimos 30 días" },
  { v: "todo", l: "Todo el historial" },
  { v: "hoy", l: "Hoy" },
  { v: "7", l: "Últimos 7 días" },
  { v: "mes", l: "Este mes" },
] as const;

export function MovimientosPantalla({
  abierta, onClose, businessId, userName, movimientos, socios, onCambio, tipoInicial = "todos",
}: {
  tipoInicial?: NonNullable<FiltroMovimientos["tipo"]>;
  abierta: boolean; onClose: () => void; businessId: string; userName: string; movimientos: Movimiento[]; socios: Socio[]; onCambio: () => void;
}) {
  // Ingresos y gastos se muestran por tandas de 30 días y se agregan más a pedido, para no armar toda la lista de una vez.
  const [periodo, setPeriodo] = React.useState<(typeof PERIODOS)[number]["v"]>("recientes");
  const [tandas, setTandas] = React.useState(1);
  const [tipo, setTipo] = React.useState<NonNullable<FiltroMovimientos["tipo"]>>(tipoInicial);
  const [cuenta, setCuenta] = React.useState<"todas" | "efectivo" | "banco">("todas");
  const [socio, setSocio] = React.useState("todos");
  const [jornada, setJornada] = React.useState<string | null>(null);

  const porTandas = periodo === "recientes" && (tipo === "todos" || tipo === "ingresos" || tipo === "gastos");
  const { filtrados, hayMas } = React.useMemo(() => {
    const hoy = diaBA(new Date().toISOString());
    const f: FiltroMovimientos = { tipo, cuenta, socio };
    if (periodo === "hoy") f.desde = hoy;
    if (periodo === "mes") f.desde = `${hoy.slice(0, 8)}01`;
    if (periodo === "7") f.desde = diaBA(new Date(Date.now() - 6 * 86_400_000).toISOString());
    if (porTandas) f.desde = diaBA(new Date(Date.now() - (tandas * DIAS_POR_TANDA - 1) * 86_400_000).toISOString());
    const lista = filtrarMovimientos(movimientos, f, diaBA).slice().reverse();
    const hayMas = porTandas && filtrarMovimientos(movimientos, { tipo, cuenta, socio }, diaBA).length > lista.length;
    return { filtrados: lista, hayMas };
  }, [movimientos, periodo, tipo, cuenta, socio, porTandas, tandas]);

  async function anular(m: Movimiento) {
    if (!m.libroId) return;
    const { error } = await sb.rpc("finanzas_anular_movimiento_v1", { p_id: m.libroId, p_reason: null, p_user_name: userName });
    if (error) return toast.error(error.message);
    toast.success("Movimiento anulado");
    onCambio();
  }

  return (
    <>
      <PantallaClientes sinBloqueo abierta={abierta} titulo="Movimientos" detalle="Historial completo del dinero del negocio" soloVolver onClose={onClose}
        fijo={
          <div className="grid grid-cols-2 gap-2">
            <select className={campoCls} value={periodo} onChange={(e) => { setPeriodo(e.target.value as typeof periodo); setTandas(1); }}>
              {PERIODOS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
            </select>
            <select className={campoCls} value={tipo} onChange={(e) => { setTipo(e.target.value as typeof tipo); setTandas(1); }}>
              <option value="todos">Todos los tipos</option>
              <option value="ingresos">Ingresos</option>
              <option value="gastos">Gastos</option>
              <option value="liquidaciones">Liquidaciones</option>
              <option value="retiros">Retiros personales</option>
              <option value="internos">Movimientos internos</option>
            </select>
            <select className={campoCls} value={cuenta} onChange={(e) => setCuenta(e.target.value as typeof cuenta)}>
              <option value="todas">Efectivo y banco</option>
              <option value="efectivo">Solo efectivo</option>
              <option value="banco">Solo fondos bancarios</option>
            </select>
            <select className={campoCls} value={socio} onChange={(e) => setSocio(e.target.value)}>
              <option value="todos">Todos los socios</option>
              {socios.map((s) => <option key={s.user_id} value={s.user_id}>{s.full_name || "Sin nombre"}</option>)}
            </select>
          </div>
        }
      >
        {filtrados.length === 0 ? (
          <div className="py-10 text-center text-sm text-white/55">No hay movimientos con estos filtros.</div>
        ) : (
          <ListaMovimientos>
            {filtrados.map((m) => (
              <FilaMovimiento key={m.id} m={m} socios={socios}
                onAbrir={m.tipo === "jornada" && m.jornadaFecha ? () => setJornada(m.jornadaFecha!) : undefined}
                onAnular={m.anulable ? () => void anular(m) : undefined}
              />
            ))}
          </ListaMovimientos>
        )}
        {hayMas && (
          <button type="button" onClick={() => setTandas((t) => t + 1)} className="mx-auto mt-3 block rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-5 py-2.5 text-sm font-semibold text-background">
            Cargar {DIAS_POR_TANDA} días más
          </button>
        )}
      </PantallaClientes>
      {jornada && <DetalleJornada businessId={businessId} fecha={jornada} onClose={() => setJornada(null)} />}
    </>
  );
}

type Detalle = {
  fecha: string; total_cobrado: number; total_gastos: number; efectivo: number; banco: number;
  metodos: Record<string, { ingresos?: number; gastos?: number }> | null; gastos: any[] | null; cobros: any[] | null;
};

function DetalleJornada({ businessId, fecha, onClose }: { businessId: string; fecha: string; onClose: () => void }) {
  const [d, setD] = React.useState<Detalle | null | undefined>(undefined);
  React.useEffect(() => {
    sb.rpc("finanzas_detalle_jornada_v1", { p_business: businessId, p_fecha: fecha }).then(({ data }: any) => setD(data ?? null));
  }, [businessId, fecha]);
  const neto = d ? Number(d.efectivo) + Number(d.banco) : 0;
  const otras = d ? Number(d.total_cobrado) - Number(d.total_gastos) - neto : 0;
  const titulo = new Date(`${fecha}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  return (
    <VentanaClippr titulo="Ingresos netos del día" subtitulo={titulo} onClose={onClose} onVolver={onClose} ancho="max-w-md">
      {d === undefined ? (
        <div className="grid place-items-center py-8"><Loader2 className="size-5 animate-spin text-white/60" /></div>
      ) : d === null ? (
        <div className="text-sm text-white/60">No se encontró el cierre de ese día.</div>
      ) : (
        <>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
            <FilaDato etiqueta="Ingresos cobrados" valor={`+${plata(Number(d.total_cobrado))}`} tono="pos" />
            <FilaDato etiqueta="Gastos pagados" valor={`−${plata(Number(d.total_gastos))}`} tono={Number(d.total_gastos) > 0 ? "neg" : undefined} />
            {Math.abs(otras) >= 1 && <FilaDato etiqueta="Otras salidas y ajustes de caja" valor={`${otras > 0 ? "−" : "+"}${plata(Math.abs(otras))}`} tono={otras > 0 ? "neg" : "pos"} />}
            <div className="my-1 border-t border-white/10" />
            <FilaDato etiqueta="Ingreso neto del día" valor={plata(neto)} fuerte tono="pos" />
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
            <div className="mb-1 text-sm font-semibold text-white">Cómo quedó el dinero</div>
            <FilaDato etiqueta="Efectivo contado" valor={plata(Number(d.efectivo))} />
            <FilaDato etiqueta="Dinero en cuenta" valor={plata(Number(d.banco))} />
          </div>
          {d.metodos && Object.keys(d.metodos).length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
              <div className="mb-1 text-sm font-semibold text-white">Ingresos por medio de pago</div>
              {Object.entries(d.metodos).map(([k, v]) => (
                <FilaDato key={k} etiqueta={METODOS[k] ?? k} valor={`${plata(Number(v.ingresos ?? 0))}${Number(v.gastos ?? 0) > 0 ? ` · gastos ${plata(Number(v.gastos))}` : ""}`} />
              ))}
            </div>
          )}
          {(d.gastos?.length ?? 0) > 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
              <div className="mb-1 text-sm font-semibold text-white">Gastos del día</div>
              {d.gastos!.map((g: any, i: number) => (
                <FilaDato key={g.id ?? i} etiqueta={g.nombre ?? "Gasto"} valor={`−${plata(Number(g.monto ?? 0))}`} tono="neg" />
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-xs text-white/45">
            <Sparkles className="size-3.5" /> {d.cobros?.length ?? 0} cobros en la jornada.
          </div>
        </>
      )}
    </VentanaClippr>
  );
}
