import type { ReactNode } from "react";
import { Info, PiggyBank } from "lucide-react";
import { VentanaClippr } from "@/components/clientes/ventana-clippr";
import {
  ESTADOS_RESERVA,
  textoMeses,
  type EstadoReserva,
  type FinanzasCalculo,
} from "@/lib/finanzas";
import { cn } from "@/lib/utils";
import { plata } from "./finanzas-ui";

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
}: {
  calculo: FinanzasCalculo;
  meses: number;
  onInfo: () => void;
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
          <div
            data-guia="cobertura"
            className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"
          >
            <span className="cj-suave text-sm">Cobertura: {textoMeses(c.mesesCubiertos)}</span>
            <span className="cj-texto inline-flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden className={cn("size-2.5 rounded-full", PUNTO[estado.id])} />
              {estado.label}
            </span>
          </div>
          <div data-guia="objetivo">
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
          <button
            type="button"
            onClick={onObjetivo}
            className="cj-violeta mt-1 -mb-1.5 min-h-11 touch-manipulation text-sm font-semibold"
          >
            Cambiar objetivo
          </button>
        </>
      )}
    </section>
  );
}

const Bloque = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section>
    <h3 className="cj-texto text-[15px] font-bold">{titulo}</h3>
    <div className="cj-suave mt-1 text-sm leading-relaxed">{children}</div>
  </section>
);

/** Contenido del ícono de información de la reserva. Información educativa: no es asesoramiento de inversión. */
export function ReservaInfo({
  estado,
  onClose,
}: {
  estado: EstadoReserva | null;
  onClose: () => void;
}) {
  return (
    <VentanaClippr titulo="Reserva acumulada" onClose={onClose} conCruz ancho="max-w-md">
      <p className="cj-suave text-sm leading-relaxed">
        Es lo que queda después de cubrir lo pendiente, hasta tu objetivo. Lo que sobra queda
        disponible para retirar.
      </p>
      <ul className="cj-linea overflow-hidden rounded-2xl border">
        {ESTADOS_RESERVA.map((e) => (
          <li
            key={e.id}
            className={cn(
              "cj-linea flex items-center justify-between gap-3 border-b px-3.5 py-2.5 last:border-b-0",
              e.id === estado && "reserva-actual",
            )}
          >
            <span className="cj-suave text-sm">{e.rango}</span>
            <span className="cj-texto inline-flex shrink-0 items-center gap-2 text-sm font-semibold">
              <span aria-hidden className={cn("size-2.5 rounded-full", PUNTO[e.id])} />
              {e.label}
            </span>
          </li>
        ))}
      </ul>
      <p className="cj-suave text-[13px]">
        La cobertura cuenta todo lo que queda libre, también lo disponible para retirar.
        Clasificación orientativa de Clippr: no depende del objetivo que elijas.
      </p>
      <Bloque titulo="Reserva recomendada">
        Recomendamos contar con una reserva de entre 3 y 6 meses de gastos esenciales para afrontar
        imprevistos y períodos de menores ingresos.
      </Bloque>
      <Bloque titulo="Alternativas para tus fondos">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong className="cj-texto">Dólares (USD):</strong> para diversificar tus ahorros.
          </li>
          <li>
            <strong className="cj-texto">Plazos fijos:</strong> para fondos que no necesitás
            utilizar inmediatamente.
          </li>
          <li>
            <strong className="cj-texto">Fondos comunes de inversión (FCI):</strong> priorizá
            alternativas de bajo riesgo y alta liquidez.
          </li>
        </ul>
      </Bloque>
      <Bloque titulo="Consejo de Clippr">
        Mantené dinero disponible para imprevistos, diversificá tus fondos y evitá comprometer el
        capital necesario para el funcionamiento de tu negocio.
      </Bloque>
      <p className="cj-suave text-[13px] leading-relaxed">
        Información educativa. Toda inversión implica riesgos y no garantiza rendimientos.
      </p>
    </VentanaClippr>
  );
}
