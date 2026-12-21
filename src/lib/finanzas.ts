// Finanzas: cálculos puros (sin pantalla ni base de datos). Una sola fuente para la tarjeta de Inicio, la pantalla de
// Finanzas y el asesor: nunca se recalcula por separado en otro lado.
//
// Reglas:
//  - Fondos disponibles = efectivo + fondos bancarios. NO se descuenta nada pendiente hasta que se paga.
//  - Obligaciones pendientes = todo lo comprometido y sin pagar: vencido, lo que vence hasta fin de mes y profesionales.
//  - Libre = fondos − obligaciones. Primero llena la reserva, hasta el objetivo que eligió el negocio (1 mes por defecto);
//    solo lo que sobra queda disponible para retirar. Ningún peso cuenta en los dos lados.
//  - La cobertura en meses y su estado salen de lo libre y no dependen del objetivo. Se recomienda entre 3 y 6 meses.
//  - Los importes se calculan exactos y se redondean solo al mostrarlos.
//  - Un retiro personal baja los fondos pero no es un gasto: no se mezcla con los gastos ni con la rentabilidad.

export type Cuenta = "efectivo" | "banco";

export type FrecuenciaGasto = "semanal" | "quincenal" | "mensual" | "bimestral" | "trimestral" | "semestral" | "anual";

export const FRECUENCIAS: { value: FrecuenciaGasto; label: string }[] = [
  { value: "semanal", label: "Semanal" },
  { value: "quincenal", label: "Quincenal" },
  { value: "mensual", label: "Mensual" },
  { value: "bimestral", label: "Bimestral" },
  { value: "trimestral", label: "Trimestral" },
  { value: "semestral", label: "Semestral" },
  { value: "anual", label: "Anual" },
];

const VECES_POR_MES: Record<FrecuenciaGasto, number> = {
  semanal: 52 / 12,
  quincenal: 2,
  mensual: 1,
  bimestral: 1 / 2,
  trimestral: 1 / 3,
  semestral: 1 / 6,
  anual: 1 / 12,
};

export type GastoFijoDef = {
  id: string;
  name: string;
  amount: number;
  frequency: FrecuenciaGasto;
  next_due: string; // YYYY-MM-DD
  note: string | null;
  active: boolean;
};

/** Gastos fijos expresados por mes (un alquiler mensual cuenta 1×, un seguro anual 1/12). */
export function gastosFijosMensuales(defs: Pick<GastoFijoDef, "amount" | "frequency" | "active">[]): number {
  return defs.filter((d) => d.active).reduce((s, d) => s + Number(d.amount) * (VECES_POR_MES[d.frequency] ?? 1), 0);
}

/** Último día del mes de una fecha YYYY-MM-DD. */
export function finDeMes(fecha: string): string {
  const [y, m] = fecha.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

function vencimiento(desde: string, frecuencia: FrecuenciaGasto, cuota: number): string {
  const dias = frecuencia === "semanal" ? 7 : frecuencia === "quincenal" ? 15 : 0;
  const [y, m, d] = desde.split("-").map(Number);
  if (dias) return new Date(Date.UTC(y, m - 1, d + dias * cuota)).toISOString().slice(0, 10);
  const meses = Math.round(1 / (VECES_POR_MES[frecuencia] ?? 1)) * cuota;
  const ultimoDia = new Date(Date.UTC(y, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + meses, Math.min(d, ultimoDia))).toISOString().slice(0, 10);
}

/**
 * Gastos fijos vencidos o que vencen hasta fin de mes y todavía no se pagaron (al pagar una cuota, el vencimiento avanza).
 * `cuotas`: cuántas impagas junta (uno semanal, o uno con meses atrasados); `pendiente`: el total que se debe.
 */
export function gastosFijosPendientes<T extends Pick<GastoFijoDef, "active" | "next_due" | "amount" | "frequency">>(
  defs: T[],
  hoy: string,
): Array<T & { cuotas: number; pendiente: number }> {
  const limite = finDeMes(hoy);
  return defs
    .filter((d) => d.active && d.next_due <= limite)
    .map((d) => {
      let cuotas = 1;
      while (cuotas < 120 && vencimiento(d.next_due, d.frequency, cuotas) <= limite) cuotas++;
      return { ...d, cuotas, pendiente: Number(d.amount) * cuotas };
    });
}

export type EstadoReserva = "vulnerable" | "en_construccion" | "saludable" | "solida";

/** Clasificación orientativa de Clippr, siempre de menor a mayor. No depende del objetivo que eligió el negocio. */
export const ESTADOS_RESERVA: Array<{ id: EstadoReserva; desde: number; label: string; rango: string }> = [
  { id: "vulnerable", desde: 0, label: "Vulnerable", rango: "Menos de 1 mes" },
  { id: "en_construccion", desde: 1, label: "En construcción", rango: "De 1 a menos de 3 meses" },
  { id: "saludable", desde: 3, label: "Saludable", rango: "De 3 a menos de 6 meses" },
  { id: "solida", desde: 6, label: "Sólida", rango: "6 meses o más" },
];

/** Punto de color de cada estado, igual en toda Finanzas: rojo, amarillo, verde y verde oscuro. */
export const PUNTO_ESTADO_RESERVA: Record<EstadoReserva, string> = {
  vulnerable: "bg-rose-500",
  en_construccion: "bg-[#f5b301]",
  saludable: "bg-[#4ade80]",
  solida: "bg-green-700",
};

export function estadoReserva(meses: number): EstadoReserva {
  return [...ESTADOS_RESERVA].reverse().find((e) => meses >= e.desde)?.id ?? "vulnerable";
}

/** «0,9 meses». Si redondear lo haría parecer de un estado mejor (2,97 → 3), se redondea hacia abajo. */
export function textoMeses(meses: number): string {
  let v = Math.round(meses * 10) / 10;
  if (estadoReserva(v) !== estadoReserva(meses)) v = Math.floor(meses * 10) / 10;
  return `${v.toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${v === 1 ? "mes" : "meses"}`;
}

/** Aviso de gastos fijos de la tarjeta de Inicio: primero los vencidos; si no hay, los que vencen en los próximos 7 días. */
export function avisoVencimientos(
  defs: Pick<GastoFijoDef, "active" | "next_due" | "name">[],
  hoy: string,
): { tono: "vencido" | "proximo"; texto: string } | null {
  const dias = (f: string) => Math.round((Date.parse(`${f}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000);
  const activos = defs.filter((d) => d.active);
  const vencidos = activos.filter((d) => dias(d.next_due) < 0);
  if (vencidos.length) return { tono: "vencido", texto: vencidos.length === 1 ? `1 gasto vencido: ${vencidos[0].name}` : `${vencidos.length} gastos vencidos` };
  const proximos = activos.filter((d) => dias(d.next_due) <= 7);
  if (!proximos.length) return null;
  if (proximos.length > 1) return { tono: "proximo", texto: `${proximos.length} gastos vencen en los próximos 7 días` };
  const n = dias(proximos[0].next_due);
  return { tono: "proximo", texto: `${proximos[0].name} vence ${n === 0 ? "hoy" : n === 1 ? "mañana" : `en ${n} días`}` };
}

/** Meses de gastos fijos que se guardan si el negocio no eligió otra cosa. */
export const RESERVA_MESES_DEFECTO = 1;
/** Lo que siempre se recomienda tener guardado. No frena los retiros. */
export const RESERVA_RECOMENDADA = { desde: 3, hasta: 6 } as const;

export type FinanzasEntrada = {
  efectivo: number;
  banco: number;
  reservaMeses: number; // meses que eligió el negocio (1 a 12)
  gastosFijosMensuales: number | null; // null = todavía no hay gastos fijos cargados
  comisionesPendientes: number;
  fijosPendientes: number;
  otrosPendientes: number;
};

export type Semaforo = "ok" | "atencion" | "alerta";

export type FinanzasCalculo = {
  efectivo: number;
  banco: number;
  total: number;
  obligaciones: number;
  gastosFijosMensuales: number;
  reservaRecomendadaDesde: number;
  reservaRecomendadaHasta: number;
  libre: number; // fondos menos obligaciones
  reservaObjetivo: number;
  reservaAcumulada: number; // lo libre, hasta el objetivo
  faltaReserva: number;
  mesesCubiertos: number | null; // null = sin datos suficientes
  estadoReserva: EstadoReserva | null;
  progresoReserva: number; // 0..1 sobre el objetivo
  disponibleRetirar: number; // lo que sobra después de las obligaciones y la reserva
  faltanGastosFijos: boolean;
  semaforo: Semaforo;
  motivos: string[]; // por qué no se recomienda retirar (vacío si sí se puede)
};

export function calcularFinanzas(i: FinanzasEntrada): FinanzasCalculo {
  const total = i.efectivo + i.banco;
  const obligaciones = Math.max(0, i.comisionesPendientes) + Math.max(0, i.fijosPendientes) + Math.max(0, i.otrosPendientes);
  const fm = i.gastosFijosMensuales != null && i.gastosFijosMensuales > 0 ? i.gastosFijosMensuales : 0;
  const faltanGastosFijos = fm === 0;
  const meses = Math.max(1, i.reservaMeses);
  const libre = Math.max(0, total - obligaciones);
  const reservaObjetivo = fm * meses;
  const reservaAcumulada = faltanGastosFijos ? libre : Math.min(libre, reservaObjetivo);
  // Sin gastos fijos no se sabe cuánto guardar: no se sugiere ningún retiro.
  const disponibleRetirar = faltanGastosFijos ? 0 : Math.max(0, libre - reservaObjetivo);
  const mesesCubiertos = faltanGastosFijos ? null : libre / fm;

  const motivos: string[] = [];
  if (total <= 0) motivos.push("No hay fondos disponibles.");
  else if (obligaciones > total) motivos.push("Las obligaciones pendientes superan los fondos disponibles.");
  else if (faltanGastosFijos) motivos.push("Sin datos suficientes: faltan los gastos fijos.");
  else if (disponibleRetirar === 0) {
    motivos.push(`Después de pagar lo pendiente, los fondos no superan la reserva de ${meses} ${meses === 1 ? "mes" : "meses"}.`);
  }

  let semaforo: Semaforo = "ok";
  if (total <= 0 || obligaciones > total) semaforo = "alerta";
  else if (disponibleRetirar === 0) semaforo = "atencion";

  return {
    efectivo: i.efectivo,
    banco: i.banco,
    total,
    obligaciones,
    gastosFijosMensuales: fm,
    reservaRecomendadaDesde: fm * RESERVA_RECOMENDADA.desde,
    reservaRecomendadaHasta: fm * RESERVA_RECOMENDADA.hasta,
    libre,
    reservaObjetivo,
    reservaAcumulada,
    faltaReserva: Math.max(0, reservaObjetivo - libre),
    mesesCubiertos,
    estadoReserva: mesesCubiertos == null ? null : estadoReserva(mesesCubiertos),
    progresoReserva: reservaObjetivo > 0 ? Math.min(1, libre / reservaObjetivo) : 0,
    disponibleRetirar,
    faltanGastosFijos,
    semaforo,
    motivos,
  };
}

/** Qué pasaría con los fondos y la reserva si se hace un retiro (para el aviso antes de confirmar). */
export function simularRetiro(c: FinanzasCalculo, importe: number) {
  const totalDespues = c.total - importe;
  const libreDespues = Math.max(0, totalDespues - c.obligaciones);
  return {
    totalDespues,
    reservaDespues: c.faltanGastosFijos ? libreDespues : Math.min(libreDespues, c.reservaObjetivo),
    mesesReservaDespues: c.faltanGastosFijos ? null : libreDespues / c.gastosFijosMensuales,
    // Sin gastos fijos no hay reserva contra la cual avisar: solo importa cubrir las obligaciones.
    superaDisponible: importe > (c.faltanGastosFijos ? c.libre : c.disponibleRetirar),
    dejaSinObligaciones: totalDespues < c.obligaciones,
    // Cuánto del retiro sale de la reserva (o de las obligaciones).
    excede: Math.max(0, importe - c.disponibleRetirar),
  };
}

// ── Movimientos ────────────────────────────────────────────────────────────

export type TipoMovimiento =
  | "jornada"
  | "gasto"
  | "gasto_fijo"
  | "liquidacion"
  | "adelanto"
  | "saldo_inicial"
  | "ajuste"
  | "aporte"
  | "traspaso"
  | "retiro_personal"
  | "reserva"
  | "anulacion";

export type JornadaRow = { id: string; fecha: string; at: string; efectivo: number; banco: number; total_cobrado: number; total_gastos: number };
export type SalidaRow = { id: string; tipo: "gasto" | "liquidacion" | "adelanto"; at: string; concepto: string; fijo?: boolean; amount: number; cuenta: Cuenta; usuario?: string | null; /** Profesional que recibió el dinero (liquidaciones y adelantos). */ profesional?: string | null };
export type LibroRow = {
  id: string;
  kind: string;
  account: "efectivo" | "banco" | "reserva";
  delta: number;
  origin: "caja" | "fondos" | null;
  payment_method: string | null;
  partner_id: string | null;
  group_id: string | null;
  reverses_id: string | null;
  note: string | null;
  at: string;
  usuario: string | null;
};

export type Movimiento = {
  id: string;
  at: string;
  tipo: TipoMovimiento;
  concepto: string;
  detalle?: string;
  dEfectivo: number;
  dBanco: number;
  /** No cambia los fondos (retiro que ya salió de la caja, reserva). */
  informativo: boolean;
  partnerId: string | null;
  usuario: string | null;
  origen: string | null;
  /** Profesional que recibió el dinero (liquidaciones y adelantos). */
  profesional?: string | null;
  /** En una anulación: tipo del movimiento que anula (para clasificarla en su categoría). */
  tipoOriginal?: TipoMovimiento;
  jornadaFecha?: string;
  libroId?: string;
  anulable: boolean;
  anulado: boolean;
  saldoAntes: number;
  saldoDespues: number;
  efectivoDespues: number;
  bancoDespues: number;
};

const ETIQUETA_LIBRO: Record<string, string> = {
  saldo_inicial: "Saldo inicial",
  ajuste: "Ajuste de saldo",
  aporte: "Aporte de capital",
  traspaso: "Movimiento interno",
  retiro_personal: "Retiro personal",
  reserva: "Reserva financiera",
};

const nombreCuenta = (a: string) => (a === "efectivo" ? "efectivo" : a === "banco" ? "fondos bancarios" : "reserva");

export function construirMovimientos(
  jornadas: JornadaRow[],
  salidas: SalidaRow[],
  libro: LibroRow[],
  fechaCorta: (fecha: string) => string = (f) => f,
): Movimiento[] {
  const anulados = new Set(libro.filter((r) => r.reverses_id).map((r) => r.reverses_id as string));
  const base = (m: Partial<Movimiento> & Pick<Movimiento, "id" | "at" | "tipo" | "concepto">): Movimiento => ({
    dEfectivo: 0,
    dBanco: 0,
    informativo: false,
    partnerId: null,
    usuario: null,
    origen: null,
    anulable: false,
    anulado: false,
    saldoAntes: 0,
    saldoDespues: 0,
    efectivoDespues: 0,
    bancoDespues: 0,
    ...m,
  });
  const lista: Movimiento[] = [];

  for (const j of jornadas) {
    lista.push(
      base({
        id: `j-${j.id}`,
        at: j.at,
        tipo: "jornada",
        concepto: "Ingresos netos del día",
        detalle: fechaCorta(j.fecha),
        dEfectivo: Number(j.efectivo),
        dBanco: Number(j.banco),
        origen: "Cierre de Caja",
        jornadaFecha: j.fecha,
      }),
    );
  }

  for (const s of salidas) {
    const monto = -Number(s.amount);
    lista.push(
      base({
        id: `s-${s.tipo}-${s.id}`,
        at: s.at,
        tipo: s.tipo === "gasto" ? (s.fijo ? "gasto_fijo" : "gasto") : s.tipo,
        concepto: s.concepto,
        dEfectivo: s.cuenta === "efectivo" ? monto : 0,
        dBanco: s.cuenta === "banco" ? monto : 0,
        origen: `Fondos del negocio · ${nombreCuenta(s.cuenta)}`,
        usuario: s.usuario ?? null,
        profesional: s.profesional ?? null,
      }),
    );
  }

  // El libro: los traspasos son dos filas con el mismo group_id (y sus anulaciones, otras dos).
  const grupos = new Map<string, LibroRow[]>();
  for (const r of libro) {
    if (r.kind === "traspaso" && r.group_id) {
      const k = `${r.group_id}:${r.reverses_id ? "a" : "o"}`;
      grupos.set(k, [...(grupos.get(k) ?? []), r]);
    }
  }
  const vistos = new Set<string>();
  const porId = new Map(libro.map((r) => [r.id, r]));
  for (const r of libro) {
    const esAnulacion = !!r.reverses_id;
    if (r.kind === "traspaso" && r.group_id) {
      const k = `${r.group_id}:${esAnulacion ? "a" : "o"}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      const filas = grupos.get(k) ?? [r];
      const dEf = filas.filter((f) => f.account === "efectivo").reduce((s, f) => s + Number(f.delta), 0);
      const dBk = filas.filter((f) => f.account === "banco").reduce((s, f) => s + Number(f.delta), 0);
      const desde = (esAnulacion ? dEf > 0 : dEf < 0) ? "efectivo" : "banco";
      const hacia = desde === "efectivo" ? "banco" : "efectivo";
      lista.push(
        base({
          id: `l-${r.id}`,
          at: r.at,
          tipo: esAnulacion ? "anulacion" : "traspaso",
          concepto: esAnulacion ? "Anulación de movimiento interno" : "Movimiento interno",
          detalle: r.note ?? undefined,
          dEfectivo: dEf,
          dBanco: dBk,
          origen: `${desde === "efectivo" ? "Efectivo" : "Fondos bancarios"} → ${hacia === "efectivo" ? "efectivo" : "fondos bancarios"}`,
          usuario: r.usuario,
          tipoOriginal: esAnulacion ? "traspaso" : undefined,
          libroId: r.id,
          anulable: !esAnulacion && !anulados.has(r.id),
          anulado: !esAnulacion && anulados.has(r.id),
        }),
      );
      continue;
    }
    const informativo = r.account === "reserva" || ((r.kind === "retiro_personal" || r.kind === "aporte") && r.origin === "caja");
    const original = r.reverses_id ? porId.get(r.reverses_id) : null;
    const etiqueta = ETIQUETA_LIBRO[r.kind] ?? "Movimiento";
    lista.push(
      base({
        id: `l-${r.id}`,
        at: r.at,
        tipo: esAnulacion ? "anulacion" : (r.kind as TipoMovimiento),
        concepto: esAnulacion ? `Anulación: ${(original ? ETIQUETA_LIBRO[original.kind] : etiqueta).toLowerCase()}` : etiqueta,
        detalle: r.note ?? undefined,
        dEfectivo: !informativo && r.account === "efectivo" ? Number(r.delta) : 0,
        dBanco: !informativo && r.account === "banco" ? Number(r.delta) : 0,
        informativo,
        partnerId: r.partner_id,
        usuario: r.usuario,
        tipoOriginal: original ? (original.kind as TipoMovimiento) : undefined,
        origen:
          r.kind === "retiro_personal"
            ? r.origin === "caja"
              ? "Caja del día"
              : `Fondos del negocio · ${nombreCuenta(r.account)}`
            : r.kind === "reserva"
              ? "Reserva"
              : nombreCuenta(r.account).replace(/^./, (c) => c.toUpperCase()),
        libroId: r.id,
        anulable: !esAnulacion && !anulados.has(r.id) && r.kind !== "reserva",
        anulado: !esAnulacion && anulados.has(r.id),
      }),
    );
  }

  lista.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  let ef = 0;
  let bk = 0;
  for (const m of lista) {
    m.saldoAntes = ef + bk;
    ef += m.dEfectivo;
    bk += m.dBanco;
    m.saldoDespues = ef + bk;
    m.efectivoDespues = ef;
    m.bancoDespues = bk;
  }
  return lista;
}

export type FiltroMovimientos = {
  desde?: string; // YYYY-MM-DD
  hasta?: string;
  tipo?: "todos" | "ingresos" | "gastos" | "retiros" | "internos" | "liquidaciones";
  cuenta?: "todas" | Cuenta;
  socio?: string | "todos";
};

const GRUPO: Record<TipoMovimiento, NonNullable<FiltroMovimientos["tipo"]>> = {
  jornada: "ingresos",
  gasto: "gastos",
  gasto_fijo: "gastos",
  liquidacion: "liquidaciones",
  adelanto: "liquidaciones",
  // «Ingresos» incluye los ingresos de jornada, los aportes y los ajustes de saldo.
  saldo_inicial: "ingresos",
  ajuste: "ingresos",
  aporte: "ingresos",
  traspaso: "internos",
  retiro_personal: "retiros",
  reserva: "internos",
  anulacion: "internos",
};

export function filtrarMovimientos(lista: Movimiento[], f: FiltroMovimientos, diaDe: (iso: string) => string): Movimiento[] {
  return lista.filter((m) => {
    const dia = diaDe(m.at);
    if (f.desde && dia < f.desde) return false;
    if (f.hasta && dia > f.hasta) return false;
    if (f.tipo && f.tipo !== "todos" && GRUPO[m.tipoOriginal ?? m.tipo] !== f.tipo) return false;
    if (f.cuenta && f.cuenta !== "todas") {
      if (f.cuenta === "efectivo" && m.dEfectivo === 0 && !m.informativo) return false;
      if (f.cuenta === "banco" && m.dBanco === 0 && !m.informativo) return false;
    }
    if (f.socio && f.socio !== "todos" && m.partnerId !== f.socio) return false;
    return true;
  });
}

/** Total retirado por persona en un período (retiros personales vigentes, sin contar los anulados ni sus anulaciones). */
export function retirosPorSocio(libro: LibroRow[], desdeIso?: string): Map<string, number> {
  const anulados = new Set(libro.filter((r) => r.reverses_id).map((r) => r.reverses_id as string));
  const out = new Map<string, number>();
  for (const r of libro) {
    if (r.kind !== "retiro_personal" || r.reverses_id || anulados.has(r.id) || !r.partner_id) continue;
    if (desdeIso && r.at < desdeIso) continue;
    out.set(r.partner_id, (out.get(r.partner_id) ?? 0) + Math.abs(Number(r.delta)));
  }
  return out;
}

// ── Resumen de un período (estadísticas y reporte) ─────────────────────────

export type ResumenPeriodo = {
  ingresosNetos: number; // cierres de caja del período
  gastosFijos: number; // gastos fijos pagados con fondos del negocio
  gastosOperativos: number; // otros gastos pagados con fondos del negocio
  liquidaciones: number; // liquidaciones y adelantos pagados con fondos del negocio
  retirosPersonales: number; // no son gasto ni bajan la rentabilidad
  aportes: number;
};

/** Suma lo que pasó desde `desdeIso` (inclusive). Los movimientos anulados y sus anulaciones no cuentan. */
export function resumirPeriodo(lista: Movimiento[], desdeIso: string): ResumenPeriodo {
  const r: ResumenPeriodo = { ingresosNetos: 0, gastosFijos: 0, gastosOperativos: 0, liquidaciones: 0, retirosPersonales: 0, aportes: 0 };
  for (const m of lista) {
    if (m.at < desdeIso || m.anulado || m.tipo === "anulacion") continue;
    const d = m.dEfectivo + m.dBanco;
    if (m.tipo === "jornada") r.ingresosNetos += d;
    else if (m.tipo === "gasto_fijo") r.gastosFijos += -d;
    else if (m.tipo === "gasto") r.gastosOperativos += -d;
    else if (m.tipo === "liquidacion" || m.tipo === "adelanto") r.liquidaciones += -d;
    else if (m.tipo === "retiro_personal") r.retirosPersonales += Math.abs(m.informativo ? m.dEfectivo + m.dBanco || 0 : d);
    else if (m.tipo === "aporte") r.aportes += d;
  }
  return r;
}
