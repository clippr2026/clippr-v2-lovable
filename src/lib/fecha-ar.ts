/**
 * Fecha y hora de Argentina de un instante, rápido. `toLocaleDateString` con zona horaria arma un formateador en
 * cada llamada: con los miles de cobros y turnos de un negocio trababa la pantalla varios segundos en el celular.
 * Acá hay un solo formateador y cada instante se convierte una vez.
 */
const formato = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const vistas = new Map<string, string>();

/** "2026-12-27 21:05:09" en hora de Argentina (igual que `toLocaleString("sv-SE")`). */
export function fechaHoraAR(iso: string): string {
  let v = vistas.get(iso);
  if (v === undefined) {
    const instante = new Date(iso);
    if (Number.isNaN(instante.getTime())) return "";
    const p: Record<string, string> = {};
    for (const parte of formato.formatToParts(instante)) p[parte.type] = parte.value;
    v = `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
    if (vistas.size > 50_000) vistas.clear();
    vistas.set(iso, v);
  }
  return v;
}

/** "2026-12-27" en hora de Argentina. */
export const diaAR = (iso: string): string => fechaHoraAR(iso).slice(0, 10);
