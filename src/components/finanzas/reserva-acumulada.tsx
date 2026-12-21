import { Banknote, Info, Landmark, PiggyBank, ShieldCheck, TrendingUp } from "lucide-react";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import {
  ESTADOS_RESERVA,
  RESERVA_RECOMENDADA,
  textoMeses,
  type EstadoReserva,
  type FinanzasCalculo,
} from "@/lib/finanzas";
import { cn } from "@/lib/utils";
import { BotonPrimario, plata } from "./finanzas-ui";

const PUNTO: Record<EstadoReserva, string> = {
  vulnerable: "bg-rose-500",
  en_construccion: "bg-[#f5b301]",
  saludable: "bg-emerald-500",
  solida: "bg-emerald-500",
};

const Fila = ({
  etiqueta,
  valor,
  fuerte,
}: {
  etiqueta: string;
  valor: string;
  fuerte?: boolean;
}) => (
  <div className="flex items-baseline justify-between gap-3 py-1.5">
    <span className="cj-suave text-sm">{etiqueta}</span>
    <span
      className={cn(
        "cj-texto text-right tabular-nums",
        fuerte ? "text-base font-bold" : "text-sm font-semibold",
      )}
    >
      {valor}
    </span>
  </div>
);

/** Cuánto hay guardado después de cubrir lo pendiente, para cuánto alcanza y cuánto falta para el objetivo. */
export function ReservaAcumulada({
  calculo: c,
  meses,
  onInfo,
  onObjetivo,
  onCargarGastos,
  onCuidar,
}: {
  calculo: FinanzasCalculo;
  meses: number;
  onInfo: () => void;
  onCuidar: () => void;
  onObjetivo: () => void;
  onCargarGastos: () => void;
}) {
  const estado = ESTADOS_RESERVA.find((e) => e.id === c.estadoReserva);
  const avance = Math.floor(c.progresoReserva * 100);
  return (
    <section className="cj-tarjeta p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="cj-texto flex min-w-0 items-center gap-2 text-[15px] font-bold">
          <PiggyBank className="cj-violeta size-4 shrink-0" />
          Reserva acumulada
          <button
            type="button"
            onClick={onInfo}
            aria-label="Cómo funciona la reserva"
            className="cj-suave -my-1.5 grid size-10 touch-manipulation place-items-center rounded-full"
          >
            <Info className="size-4" />
          </button>
        </div>
      </div>
      {!estado || c.mesesCubiertos == null ? (
        <>
          <div data-guia="reserva" className="cj-texto mt-1 text-lg font-semibold">
            Sin datos suficientes
          </div>
          <button
            type="button"
            onClick={onCargarGastos}
            className="cj-violeta mt-1 min-h-11 touch-manipulation text-left text-sm font-semibold"
          >
            Cargar gastos fijos
          </button>
        </>
      ) : (
        <>
          <div
            data-guia="reserva"
            className="cj-texto mt-1 text-3xl font-extrabold tracking-tight tabular-nums"
          >
            {plata(c.reservaAcumulada)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <span className="cj-suave text-sm">Cobertura: {textoMeses(c.mesesCubiertos)}</span>
            <span className="cj-texto inline-flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden className={cn("size-2.5 rounded-full", PUNTO[estado.id])} />
              {estado.label}
            </span>
          </div>
          <div>
            <div
              role="progressbar"
              aria-label="Avance hacia el objetivo"
              aria-valuenow={avance}
              aria-valuemin={0}
              aria-valuemax={100}
              className="reserva-barra mt-3 h-2.5 overflow-hidden rounded-full"
            >
              <div className="reserva-avance h-full rounded-full" style={{ width: `${avance}%` }} />
            </div>
            <div className="cj-suave mt-1.5 text-[13px] tabular-nums">{avance}% del objetivo</div>
            <div className="cj-linea mt-3 border-t pt-2">
              <Fila etiqueta="Gastos mensuales" valor={plata(c.gastosFijosMensuales)} />
              <Fila
                etiqueta={`Objetivo (${meses} ${meses === 1 ? "mes" : "meses"})`}
                valor={plata(c.reservaObjetivo)}
              />
              {c.faltaReserva > 0 ? (
                <Fila etiqueta="Te falta" valor={plata(c.faltaReserva)} fuerte />
              ) : (
                <Fila etiqueta="Te falta" valor="Nada, objetivo alcanzado" fuerte />
              )}
            </div>
          </div>
          <div className="-mb-1.5 mt-1 flex flex-wrap items-center justify-between gap-x-4">
            <button
              type="button"
              onClick={onObjetivo}
              className="cj-violeta min-h-11 touch-manipulation text-sm font-semibold"
            >
              Cambiar objetivo
            </button>
            <button
              type="button"
              onClick={onCuidar}
              className="cj-violeta min-h-11 touch-manipulation text-sm font-semibold"
            >
              Cómo cuidar mi reserva
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const ALTERNATIVAS = [
  {
    icono: Banknote,
    titulo: "Dólares (USD)",
    texto: "Una alternativa para diversificar tus ahorros.",
  },
  {
    icono: Landmark,
    titulo: "Plazos fijos",
    texto: "Para el dinero que no necesitás utilizar de inmediato.",
  },
  {
    icono: TrendingUp,
    titulo: "Fondos comunes de inversión",
    texto:
      "Priorizá opciones de bajo riesgo y rápida disponibilidad, como los fondos money market.",
  },
];

/** «Cómo cuidar tu reserva»: información educativa, no es asesoramiento de inversión. Sin criptomonedas. */
export function CuidarReserva({
  gastosMensuales,
  onClose,
}: {
  /** Gastos fijos mensuales de la sucursal; sin ellos no se sugieren importes. */
  gastosMensuales: number;
  onClose: () => void;
}) {
  const sugeridas = [RESERVA_RECOMENDADA.desde, RESERVA_RECOMENDADA.hasta];
  return (
    <VentanaClippr
      titulo="Cómo cuidar tu reserva"
      onClose={onClose}
      conCruz
      ancho="max-w-md"
      footer={<BotonPrimario onClick={onClose} className="w-full">Entendido</BotonPrimario>}
    >
      <p className="cj-texto text-[15px] leading-snug">
        Como objetivo orientativo, procurá contar con una reserva de entre{" "}
        {RESERVA_RECOMENDADA.desde} y {RESERVA_RECOMENDADA.hasta} meses de gastos del negocio.
      </p>
      {gastosMensuales > 0 ? (
        <div className="cj-relleno rounded-2xl px-4 py-3">
          <div className="cj-suave text-[13px]">Reserva sugerida para tu negocio</div>
          {sugeridas.map((m, i) => (
            <div key={m} className={cn(i > 0 && "cj-linea mt-2.5 border-t pt-2.5")}>
              <div className="cj-texto text-2xl font-extrabold tracking-tight tabular-nums">
                {plata(gastosMensuales * m)}
              </div>
              <div className="cj-suave text-[13px]">{m} meses de gastos</div>
            </div>
          ))}
        </div>
      ) : null}
      <section>
        <h3 className="cj-texto text-[15px] font-bold">
          ¿Dónde podés guardar o invertir tu reserva?
        </h3>
        <ul className="mt-1">
          {ALTERNATIVAS.map(({ icono: Icono, titulo, texto }) => (
            <li key={titulo} className="cj-linea flex gap-3 border-b py-3 last:border-b-0">
              <span className="cj-relleno grid size-9 shrink-0 place-items-center rounded-xl">
                <Icono className="size-[18px] cj-cuidar-verde" />
              </span>
              <div>
                <div className="cj-texto text-sm font-bold">{titulo}</div>
                <div className="cj-suave text-sm leading-snug">{texto}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <div className="cj-cuidar-consejo rounded-2xl px-4 py-3">
        <div className="flex items-center gap-1.5 text-sm font-bold cj-cuidar-verde">
          <ShieldCheck className="size-4" /> Consejo de Clippr
        </div>
        <p className="cj-texto mt-1 text-sm leading-snug">
          La prioridad de tu reserva es proteger tu negocio, no maximizar la rentabilidad. Mantené
          una parte disponible para emergencias.
        </p>
      </div>
      <p className="cj-suave text-[13px] leading-snug">
        Información orientativa. Toda inversión implica riesgos y no garantiza rendimientos.
      </p>
    </VentanaClippr>
  );
}
