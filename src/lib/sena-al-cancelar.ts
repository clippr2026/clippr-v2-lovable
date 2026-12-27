import type { DevolucionSena } from "@/components/senas/devolucion-sena";

export type OpcionSena = "rechazar" | "llego" | "despues";

/** Qué se hace con una seña por revisar cuando se cancela su turno. */
export type DecisionSena =
  | { tipo: "rechazar" }
  | { tipo: "despues" }
  | { tipo: "retener"; importe: number }
  | { tipo: "devolver"; importe: number; devolucion: DevolucionSena };

/** Aceptar la seña exige el importe que llegó; devolverla, además, de dónde sale la plata. */
export function decisionLista(d: DecisionSena): boolean {
  if (d.tipo === "rechazar" || d.tipo === "despues") return true;
  if (!(d.importe > 0)) return false;
  return d.tipo === "retener" || d.devolucion.origen === "otros" || d.devolucion.medio !== null;
}

/** Aviso en «Señas por revisar» cuando el turno ya no sigue en pie. */
export function avisoTurnoCaido(estado: string | null | undefined): string | null {
  if (estado === "cancelled") return "Turno cancelado";
  if (estado === "no_show") return "No asistió";
  return null;
}
