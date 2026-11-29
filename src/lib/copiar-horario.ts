// «Copiar a otros días» (Página de reservas → Horarios del local).
export type DiaDelLocal = {
  name: string;
  open: string;
  close: string;
  breakStart: string;
  breakEnd: string;
  enabled: boolean;
};

/** Los días elegidos quedan abiertos con el horario y el descanso del día de origen. No guarda nada. */
export function copiarHorario<T extends DiaDelLocal>(dias: T[], origen: number, destinos: number[]): T[] {
  const base = dias[origen];
  if (!base) return dias;
  return dias.map((d, i) =>
    i !== origen && destinos.includes(i)
      ? { ...d, enabled: true, open: base.open, close: base.close, breakStart: base.breakStart, breakEnd: base.breakEnd }
      : d,
  );
}
