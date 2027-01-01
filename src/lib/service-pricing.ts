// Única fuente de verdad para resolver el precio y la duración efectivos de
// un servicio para un profesional determinado. Todo módulo que necesite
// saber "cuánto cuesta / cuánto dura este servicio con este profesional"
// (Agenda, Mi Agenda, Caja, Página Pública) debe pasar por acá — nada de
// recalcular a mano leyendo `price_catalog.price`/`duration_min` directo,
// para que Liquidaciones y Reportes (que solo leen el valor ya congelado en
// `appointments.service_price`/`duration_min` al momento de la reserva)
// queden automáticamente consistentes con lo que se muestra en el resto de
// la app, y para que una futura promoción/convenio se pueda enchufar acá una
// sola vez en lugar de en cada punto de consumo.
//
// Arquitectura desacoplada entre los 3 módulos que tocan precio:
//   - Servicios (price_catalog): nombre, precio estándar, duración estándar.
//   - Equipo (_employeeServiceOverrides): precio/duración por profesional.
//   - Promociones (_promotions, más abajo): descuentos, códigos, vigencias
//     y restricciones — nunca toca price_catalog ni los overrides, solo los
//     referencia por id. El precio final siempre se compone en ese orden:
//     resolveServicePricing() (Servicios + Equipo) → applyPromotionDiscount()
//     (Promociones).
import { DEFAULT_COMMISSION_RULE, commissionBaseForRule, type CommissionRule } from "@/lib/commission-rule";

import type { DayKey } from "@/lib/availability";

export type ServiceOverrideConfig = {
  // Si el profesional ofrece este servicio. undefined (configs guardadas
  // antes de que existiera este campo) se trata como true — ver
  // isServiceOfferedByEmployee. Solo un false explícito lo deshabilita.
  enabled?: boolean;
  useStandardDuration: boolean;
  duration_min: string;
  useStandardPrice: boolean;
  price: string;
  // "Precio efectivo": un segundo precio estático (no confundir con
  // "Precio en efectivo" de Servicios/Caja, que es el descuento por pago en
  // efectivo) — el precio final a mostrar en la Página Pública, editable por
  // servicio y, acá, por profesional. undefined (configs guardadas antes de
  // que existiera este campo) se trata como true, igual criterio que el
  // resto de los "usar estándar".
  useStandardEffectivePrice?: boolean;
  effectivePrice?: string;
};

export type EmployeeServiceOverrideMap = Record<
  string,
  Record<string, ServiceOverrideConfig>
>;

export type ResolvableService = {
  id: string;
  price: number | string | null | undefined;
  duration_min?: number | string | null;
  // % de descuento por pago en efectivo (Configuración → Servicios →
  // "Precio en efectivo") — es la MISMA fuente que "Precio efectivo
  // estándar" acá y en Equipo, no un concepto nuevo. 0/null = sin precio en
  // efectivo configurado, no se muestra "Efectivo" a menos que el
  // profesional tenga su propio override.
  cash_discount?: number | string | null;
};

// Reconstruye el precio en efectivo a partir del % guardado — misma fórmula
// que usa Configuración → Servicios (priceToCash) para que el valor
// coincida exactamente con lo que el dueño tipeó ahí, sin un campo aparte.
export function computeStandardEffectivePrice(
  price: number | string | null | undefined,
  cashDiscountPercent: number | string | null | undefined,
): number | null {
  const p = Number(price ?? 0) || 0;
  const d = Number(cashDiscountPercent ?? 0) || 0;
  if (p <= 0 || d <= 0) return null;
  return Math.max(0, Math.round(p - (p * d) / 100));
}

export type ResolvedServicePricing = {
  price: number;
  duration_min: number;
  priceOverridden: boolean;
  durationOverridden: boolean;
  // null = ni el servicio ni el profesional tienen precio efectivo
  // configurado — la Página Pública no debe mostrar la línea "Efectivo".
  effectivePrice: number | null;
  effectivePriceOverridden: boolean;
  // Tope de la base de comisión (ver computeCommissionAmount/
  // commissionBaseForLine) — a diferencia de `effectivePrice`, NUNCA es
  // null si el servicio tiene un "Precio en efectivo" estándar configurado,
  // aunque el profesional haya desactivado explícitamente su propio precio
  // en efectivo (useStandardEffectivePrice: false sin valor propio cargado
  // — eso solo significa "no lo quiero mostrar en la Página Pública", no
  // "sin tope de comisión"). Antes se reutilizaba `effectivePrice` para
  // ambos usos y ese desactivado silencioso volaba el tope de comisión
  // también — un profesional con "Precio en efectivo" apagado terminaba
  // comisionando sobre el precio de lista completo sin que nadie lo haya
  // decidido así.
  commissionCapPrice: number | null;
};

export function resolveServicePricing(
  service: ResolvableService,
  employeeId: string | null | undefined,
  overridesMap: EmployeeServiceOverrideMap | null | undefined,
): ResolvedServicePricing {
  const standardPrice = Number(service.price ?? 0) || 0;
  const standardDuration = Number(service.duration_min ?? 30) || 30;
  const standardEffectivePrice = computeStandardEffectivePrice(
    service.price,
    service.cash_discount,
  );

  const cfg = employeeId ? overridesMap?.[employeeId]?.[service.id] : undefined;

  const priceOverridden =
    !!cfg && cfg.useStandardPrice === false && cfg.price.trim() !== "";
  const durationOverridden =
    !!cfg &&
    cfg.useStandardDuration === false &&
    cfg.duration_min.trim() !== "";

  // "Usar precio efectivo estándar" desactivado + valor propio > 0 → ese
  // valor. Desactivado sin valor propio (vacío, 0 o no numérico) → sin
  // precio efectivo para este profesional, NUNCA hereda el estándar del
  // servicio — a diferencia de precio/duración, acá 0 significa "no tiene",
  // no "usar el estándar" (por eso no se puede usar
  // `Number(cfg.effectivePrice) || standardEffectivePrice`: 0 es falsy y
  // haría fallback al estándar por error — este era el bug de Alan).
  const customEffectivePrice =
    !!cfg && cfg.useStandardEffectivePrice === false
      ? Number(cfg.effectivePrice ?? "0") || 0
      : null;
  const effectivePriceOverridden =
    customEffectivePrice != null && customEffectivePrice > 0;
  const usesStandardEffectivePrice = !cfg || cfg.useStandardEffectivePrice !== false;

  return {
    price: priceOverridden ? Number(cfg!.price) || standardPrice : standardPrice,
    duration_min: durationOverridden
      ? Number(cfg!.duration_min) || standardDuration
      : standardDuration,
    priceOverridden,
    durationOverridden,
    effectivePrice: usesStandardEffectivePrice
      ? standardEffectivePrice
      : effectivePriceOverridden
        ? customEffectivePrice
        : null,
    effectivePriceOverridden,
    // Valor propio real (>0) si existe; si no, siempre el estándar del
    // servicio — nunca null solo porque el profesional apagó su precio en
    // efectivo público sin cargar uno propio.
    commissionCapPrice: effectivePriceOverridden ? customEffectivePrice : standardEffectivePrice,
  };
}

// ─────────────────────── Comisión por servicio (Equipo) ────────────────────
// Configuración → Equipo → [profesional] → Servicios: cada servicio puede
// tener su propia comisión ("% comisión" / "Monto fijo"), guardada en
// business_settings.schedule._employeeCommissions[employeeId][serviceId].
// Es un mapa SEPARADO de EmployeeServiceOverrideMap (ese es precio/duración,
// este es comisión) — antes existía pero ningún cobro lo leía: Caja siempre
// aplicaba únicamente el % o monto fijo GENERAL de employees.commission_pct/
// commission_fixed, así que un profesional con comisión configurada por
// servicio nunca generaba fila en commission_records (Liquidaciones le
// quedaba en $0 sin importar cuánto facturara). computeCommissionAmount es
// la única fuente de verdad para resolver esto — la usa registerPayment()
// al cobrar (fuente real de commission_records) y debe usarla cualquier
// otro lugar que quiera mostrar "cuánto de comisión generó esta venta".
export type CommissionMode = "percent" | "fixed";
// noCommission: el profesional NO genera comisión en ese servicio (se carga en Servicios > Profesionales).
// previous: comisión que rigió con el precio anterior. Los turnos agendados antes de un aumento se cobran al precio
// viejo (listPrice <= previous.listPrice) y conservan esa comisión; los que se cobran al precio nuevo usan «value».
// Se quita cuando ya no quedan turnos con el precio viejo.
export type CommissionPrevious = { value: string; listPrice: number };
// noComisionable: importe fijo en $ que se resta de la base de comisión de ese servicio (solo en la entrada "*" del
// servicio, vale para todos los profesionales). No cambia el precio del cliente ni afecta montos fijos ni propinas.
export type CommissionConfig = { enabled?: boolean; mode: CommissionMode; value: string; noCommission?: boolean; previous?: CommissionPrevious; noComisionable?: number };

/** Importe o porcentaje escrito por una persona: acepta coma o punto decimal («45,46» = 45.46). */
export function numeroComision(v: unknown): number {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
export type EmployeeCommissionMap = Record<string, Record<string, CommissionConfig>>;

// undefined/sin entrada = no hay override para ESE servicio puntual (cae al
// fallback general). Un enabled === false explícito también lo ignora —
// mismo criterio que isServiceOfferedByEmployee, aunque en la práctica la UI
// de Equipo no expone ese switch para comisión de servicios (ver comentario
// en equipo-section.tsx: siempre queda enabled:true al guardar).
export const SERVICE_COMMISSION_KEY = "*";

export function resolveServiceCommission(
  serviceId: string | null | undefined,
  employeeId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
): CommissionConfig | null {
  if (!serviceId || !employeeId) return null;
  const own = commissionsMap?.[employeeId]?.[serviceId];
  // "No genera comisión en este servicio": comisión fija de $0, no cae a ninguna otra.
  if (own?.noCommission === true) return { enabled: true, mode: "fixed", value: "0", noCommission: true };
  if (own) return own.enabled === false ? null : own;
  // Comisión del servicio (Servicios > Datos), guardada bajo la clave "*": rige para todos los profesionales
  // que no tengan una propia en ese servicio.
  const forService = commissionsMap?.[SERVICE_COMMISSION_KEY]?.[serviceId];
  if (!forService || forService.enabled === false) return null;
  // Entrada guardada solo por el importe no comisionable (sin comisión escrita): no es una comisión del servicio.
  if (String(forService.value ?? "").trim() === "") return null;
  return forService;
}

/** Importe no comisionable de un servicio ($ por unidad, 0 si no tiene). Se lee siempre de la entrada del servicio. */
export function importeNoComisionable(
  serviceId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
): number {
  if (!serviceId) return 0;
  const n = Number(commissionsMap?.[SERVICE_COMMISSION_KEY]?.[serviceId]?.noComisionable ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Base de comisión después de restar el importe no comisionable (nunca negativa). */
export function baseConNoComisionable(base: number, noComisionable: number, qty: number): number {
  return Math.max(0, base - Math.max(0, noComisionable) * (qty > 0 ? qty : 1));
}

// ────────────────── Concepto visible en Liquidaciones (varios ítems) ───────
// Un servicio SIEMPRE es comisionable (cae al % general si no tiene override
// propio — ver computeCommissionAmount). Un producto de catálogo SOLO es
// comisionable si tiene un override activo con valor > 0 — mismo criterio
// exacto que ya decide si genera plata de comisión o no, acá se reusa para
// decidir si se MUESTRA en el concepto, nunca una regla nueva/paralela.
export type DisplayConceptItem = {
  id?: string | null;
  name?: string | null;
  is_catalog?: boolean | null;
};

export function isItemCommissionable(
  item: DisplayConceptItem,
  employeeId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
): boolean {
  if (!item.is_catalog) return true;
  const cfg = resolveServiceCommission(item.id, employeeId, commissionsMap);
  return !!cfg && numeroComision(cfg.value) > 0;
}

// Filtra el concepto a mostrar en Liquidaciones: un producto de catálogo sin
// comisión activa (o con comisión $0 configurada) no debe concatenarse al
// nombre del servicio, aunque sí se haya vendido de verdad — el item sigue
// completo en payments.items para auditoría, esto es solo la etiqueta.
// `items` ausente o con un solo ítem no tiene nada para filtrar: se devuelve
// el service_name guardado tal cual (ventas viejas pre-items, o liquidaciones
// de antes del snapshot con settlement_run_sales).
export function resolveDisplayConcept(
  items: DisplayConceptItem[] | null | undefined,
  employeeId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
  fallbackServiceName: string | null | undefined,
): string {
  const fallback = fallbackServiceName ?? "Servicio";
  if (!Array.isArray(items) || items.length <= 1) return fallback;
  const names = items
    .filter((item) => isItemCommissionable(item, employeeId, commissionsMap))
    .map((item) => item.name)
    .filter((name): name is string => Boolean(name && name.trim()));
  return names.length > 0 ? names.join(" / ") : fallback;
}

export type CommissionableItem = {
  amount: number; // precio unitario BRUTO, antes de descuento (NO multiplicado por qty)
  qty?: number;
  serviceId?: string | null;
  // Precio efectivo (= "Precio en efectivo" del servicio, Configuración →
  // Servicios/Equipo) — tope de la base de comisión: nunca se calcula
  // comisión sobre más que esto, aunque el cliente haya pagado más (lista,
  // débito/crédito/QR). null/undefined = el servicio no tiene precio
  // efectivo configurado → sin tope, se usa el neto real tal cual.
  effectivePrice?: number | null;
  // Precio de lista unitario (solo lo usa la base «Precio de lista»). Sin dato = se usa el importe cobrado.
  listPrice?: number | null;
  // Precio de lista que corresponde a ESTE profesional (el propio, si tiene). Manda sobre listPrice en la base
  // «Precio de lista»; listPrice sigue siendo el general del catálogo.
  commissionListPrice?: number | null;
  // Descuento en $ YA ATRIBUIDO a esta línea completa (qty incluido, no
  // por unidad) — quien arma la venta decide cómo repartir un descuento de
  // carrito entre sus ítems (una promo solo entre los que alcanza; un
  // descuento manual, prorrateado por peso entre todos — ver
  // cash-register.tsx). 0/undefined = esta línea no tuvo descuento.
  discountAmount?: number;
  // Producto de catálogo (no servicio) — ver computeCommissionAmount: un
  // producto SIN override propio activo nunca cae al % general del
  // profesional (ese fallback es solo para servicios). false/undefined =
  // servicio, se comporta como siempre.
  isCatalog?: boolean;
};

export type CommissionBreakdown = {
  // Ya es el monto FINAL a comisionar por los ítems/porcentaje — nunca se
  // vuelve a escalar por ningún descuento: cada línea ya restó su propio
  // discountAmount y aplicó el tope de precio efectivo antes de multiplicar
  // por el %.
  pctAmount: number;
  // Monto fijo (por servicio con override, o el fallback general de monto
  // fijo) — ajeno al precio por definición: no lleva tope de precio
  // efectivo ni baja con los descuentos (ver comisionDeVenta).
  fixedAmount: number;
};

// Base de comisión de UNA línea: el menor valor entre el precio efectivo
// del servicio (tope) y el importe neto realmente cobrado por esa línea
// (bruto menos su descuento ya atribuido) — nunca el precio de lista si
// supera al efectivo, nunca más que lo que el cliente realmente pagó.
// Único punto que aplica esta regla; todo lo demás (Caja, Agenda,
// Liquidaciones, Historial del profesional) pasa por computeCommissionAmount.
function commissionBaseForLine(item: CommissionableItem, qty: number, rule: CommissionRule): number {
  const grossLine = Number(item.amount ?? 0) * qty;
  const cap =
    item.effectivePrice != null && Number(item.effectivePrice) > 0
      ? Number(item.effectivePrice) * qty
      : null;
  // Regla configurable (Configuración → Cálculo de comisiones). Por defecto: tope = precio
  // efectivo, reducido por descuentos — igual que siempre.
  const listUnit = Number(item.commissionListPrice ?? item.listPrice ?? 0);
  const list = listUnit > 0 ? listUnit * qty : null;
  return commissionBaseForRule(rule, grossLine, Number(item.discountAmount ?? 0), cap, list);
}

/** Comisión que le toca a un ítem: porcentaje o monto fijo. null = no genera comisión. */
export function comisionAplicada(
  item: Pick<CommissionableItem, "serviceId" | "listPrice">,
  employeeId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
): { mode: CommissionMode; value: number } | null {
  const cfg = resolveServiceCommission(item.serviceId, employeeId, commissionsMap);
  if (!cfg) return null;
  const lista = Number(item.listPrice ?? 0);
  const usaPrecioViejo = cfg.previous && lista > 0 && lista <= Number(cfg.previous.listPrice) + 0.5;
  return { mode: cfg.mode === "fixed" ? "fixed" : "percent", value: numeroComision(usaPrecioViejo ? cfg.previous!.value : cfg.value) };
}

/**
 * Comisión final de una venta: los porcentajes ya traen su descuento aplicado y los montos fijos se pagan enteros.
 * Nunca supera lo cobrado en la venta (register_sale rechaza una comisión mayor al total).
 */
export function comisionDeVenta({ pctAmount, fixedAmount }: CommissionBreakdown, total: number): number {
  return Math.round(Math.min(Math.max(0, total), pctAmount + fixedAmount));
}

// Comisión total de una venta con uno o más ítems. Cada ítem resuelve su
// propia comisión por servicio/producto si existe (override con mode
// "fixed" o "pct", configurado en Equipo → profesional → Comisiones →
// Servicios/Catálogo).
//
// El fallback general (commissionPct) SOLO aplica a servicios sin
// override propio — nunca a productos de catálogo. Un producto vive en
// Equipo → Comisiones → Catálogo con su propio switch activo/inactivo
// (default inactivo): si no tiene override activo, la venta de ESE
// producto no genera comisión, aunque el profesional tenga % general
// configurado para sus servicios. Antes esto no distinguía is Catalog, así
// que un producto sin configurar (switch apagado, el estado por default)
// terminaba cobrando el % general igual — comisión que nadie activó a
// propósito.
//
// fallback.commissionFixed (employees.commission_fixed) se ignora acá a
// propósito: es una columna que nunca se expone ni se edita desde
// Configuración → Equipo (ninguna UI la escribe), así que un valor viejo
// ahí no representa ninguna configuración activa real del profesional —
// si se lo dejaba participar, le ganaba en silencio a commission_pct (que
// SÍ es lo que el dueño ve y edita en Equipo), dando una comisión que no
// coincidía con "lo que dice Equipo". Única fuente de verdad del fallback
// general: commission_pct.
export function computeCommissionAmount(
  items: CommissionableItem[],
  employeeId: string | null | undefined,
  commissionsMap: EmployeeCommissionMap | null | undefined,
  fallback: { commissionFixed?: number | null; commissionPct?: number | null },
  rule: CommissionRule = DEFAULT_COMMISSION_RULE,
): CommissionBreakdown {
  let pctAmount = 0;
  let fixedAmount = 0;
  for (const item of items) {
    const qty = Number(item.qty ?? 1) || 1;
    const baseLine = commissionBaseForLine(item, qty, rule);
    const cfg = comisionAplicada(item, employeeId, commissionsMap);
    // La comisión se define por servicio (y por profesional dentro del servicio). Sin comisión cargada
    // para ese servicio no hay comisión: ya no se usa el % general de la ficha de Equipo.
    if (cfg) {
      const val = cfg.value;
      if (cfg.mode === "fixed") fixedAmount += val;
      else pctAmount += baseConNoComisionable(baseLine, importeNoComisionable(item.serviceId, commissionsMap), qty) * (val / 100);
    }
  }
  return { pctAmount: Math.round(pctAmount), fixedAmount: Math.round(fixedAmount) };
}

// Si el profesional ofrece este servicio para reserva online. Sin
// configuración guardada (o guardada antes de que existiera este campo) =
// lo ofrece, igual que el resto de los switches "activo por default" de la
// app (is_active, visibility.employees, etc.) — solo un false explícito lo
// saca de circulación.
export function isServiceOfferedByEmployee(
  serviceId: string,
  employeeId: string | null | undefined,
  overridesMap: EmployeeServiceOverrideMap | null | undefined,
): boolean {
  if (!employeeId) return true;
  return overridesMap?.[employeeId]?.[serviceId]?.enabled !== false;
}

export type ServiceRange = {
  price: { min: number; max: number; hasVariation: boolean };
  duration: { min: number; max: number; hasVariation: boolean };
};

// Para la Página Pública: antes de elegir profesional solo se puede mostrar
// un rango de precio y de duración entre los profesionales visibles para
// ese servicio. Si todos coinciden, no hay rango — se muestra el valor
// único como si fuera un solo profesional.
export function getServiceRange(
  service: ResolvableService,
  employeeIds: string[],
  overridesMap: EmployeeServiceOverrideMap | null | undefined,
): ServiceRange {
  const standardPrice = Number(service.price ?? 0) || 0;
  const standardDuration = Number(service.duration_min ?? 30) || 30;
  if (employeeIds.length === 0) {
    return {
      price: { min: standardPrice, max: standardPrice, hasVariation: false },
      duration: { min: standardDuration, max: standardDuration, hasVariation: false },
    };
  }
  const resolved = employeeIds.map((employeeId) =>
    resolveServicePricing(service, employeeId, overridesMap),
  );
  const prices = resolved.map((r) => r.price);
  const durations = resolved.map((r) => r.duration_min);
  const priceMin = Math.min(...prices);
  const priceMax = Math.max(...prices);
  const durationMin = Math.min(...durations);
  const durationMax = Math.max(...durations);
  return {
    price: { min: priceMin, max: priceMax, hasVariation: priceMin !== priceMax },
    duration: {
      min: durationMin,
      max: durationMax,
      hasVariation: durationMin !== durationMax,
    },
  };
}

// Texto único "duración · precio" para la Página Pública, siguiendo siempre
// el mismo orden y las mismas reglas de rango:
//   - sin variación:        "30 min · $20.000"
//   - duración variable:    "30–60 min · $20.000"
//   - precio variable:      "30 min · Desde $20.000"
//   - ambos variables:      "30–60 min · Desde $20.000"
export function formatServiceRangeLabel(
  range: ServiceRange,
  formatMoney: (value: number) => string,
): string {
  const durationLabel = range.duration.hasVariation
    ? `${range.duration.min}–${range.duration.max} min`
    : `${range.duration.min} min`;
  const priceLabel = range.price.hasVariation
    ? `Desde ${formatMoney(range.price.min)}`
    : formatMoney(range.price.min);
  return `${durationLabel} · ${priceLabel}`;
}

// ─────────────────────────── Promociones (Fase 2) ───────────────────────────
// Administradas por completo desde Configuración → Promociones, guardadas en
// business_settings.schedule._promotions (mismo criterio JSONB que el resto
// de esta app — no hay tabla ni migración nueva). Solo se aplican en la
// Página Pública; Agenda/Mi Agenda/Caja no las consumen en esta fase.

export type PromotionDiscountType = "percent" | "fixed";

export type PromoDaySchedule = {
  enabled: boolean;
  start: string; // "" = sin franja horaria ese día (todo el día habilitado)
  end: string;
};

export type Promotion = {
  id: string;
  name: string;
  imageUrl: string | null;
  description: string;
  active: boolean;
  discountType: PromotionDiscountType;
  discountValue: string; // raw input
  requiresCode: boolean;
  code: string; // guardado normalizado (trim + uppercase)
  serviceIds: string[];
  categoryNames: string[];
  employeeIds: string[];
  // false (default) = promoción siempre vigente, sin fechas/días/horarios —
  // solo depende del switch "Activa" de la lista. true = respeta
  // startDate/endDate/days como restricción real.
  hasVigencia: boolean;
  startDate: string; // "" = sin inicio
  endDate: string; // "" = sin fin
  days: Record<DayKey, PromoDaySchedule>;
  maxUsesTotal: number | null;
  maxUsesPerClient: number | null;
  usageCount: number;
  usedByClient: Record<string, number>;
  // Promo para grupos de amigos: cantidad de personas que tienen que reservar
  // juntas (2 o más). Sin este campo (o menor a 2) es una promo común.
  groupSize?: number;
};

export function isGroupPromotion(promo: Pick<Promotion, "groupSize">): boolean {
  return (promo.groupSize ?? 0) >= 2;
}

// Las promociones creadas antes de que existiera el switch "Vigencia" no
// tienen ese campo guardado. Se completa una sola vez al cargar: si ya tenía
// fechas o días/horarios restringidos, se preserva ese comportamiento
// (hasVigencia = true); si no, se entiende que siempre fue "siempre
// vigente" (hasVigencia = false), sin cambiar su comportamiento real.
export function backfillPromotionVigencia(promo: Promotion): Promotion {
  if (typeof promo.hasVigencia === "boolean") return promo;
  const hasExplicitVigencia =
    !!promo.startDate ||
    !!promo.endDate ||
    Object.values(promo.days ?? {}).some((d) => !d.enabled || d.start || d.end);
  return { ...promo, hasVigencia: hasExplicitVigencia };
}

function toDayKey(date: Date): DayKey {
  const keys: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return keys[date.getDay()];
}

export function hasPromotionReachedLimit(promo: Promotion): boolean {
  return promo.maxUsesTotal != null && promo.usageCount >= promo.maxUsesTotal;
}

export function getPromotionUsesRemaining(promo: Promotion): number | null {
  if (promo.maxUsesTotal == null) return null;
  return Math.max(0, promo.maxUsesTotal - promo.usageCount);
}

// Normaliza los datos de contacto del cliente en las mismas claves que se
// guardan en `usedByClient`, para poder chequear/incrementar de forma
// consistente en los dos lugares.
export function normalizeClientKeys(phone: string, email: string): string[] {
  const keys: string[] = [];
  const p = phone.replace(/\D/g, "");
  if (p) keys.push(`phone:${p}`);
  const e = email.trim().toLowerCase();
  if (e) keys.push(`email:${e}`);
  return keys;
}

export function hasClientReachedPerClientLimit(
  promo: Promotion,
  clientKeys: string[],
): boolean {
  if (promo.maxUsesPerClient == null) return false;
  return clientKeys.some(
    (key) => (promo.usedByClient[key] ?? 0) >= promo.maxUsesPerClient!,
  );
}

// Activa + dentro de vigencia (fecha) + día de semana habilitado + (si ese
// día tiene franja horaria) hora dentro de esa franja + cupo total no
// agotado. No chequea el límite por cliente (recién se conoce el
// teléfono/email en el paso "Tus datos", más adelante en el flujo).
export function isPromotionCurrentlyValid(
  promo: Promotion,
  when: Date,
): boolean {
  if (!promo.active) return false;
  if (hasPromotionReachedLimit(promo)) return false;
  // Sin vigencia configurada: siempre válida en cuanto a fecha/día/hora,
  // solo depende de "Activa" y del cupo.
  if (!promo.hasVigencia) return true;

  if (promo.startDate && when < new Date(`${promo.startDate}T00:00:00`)) return false;
  if (promo.endDate && when > new Date(`${promo.endDate}T23:59:59`)) return false;

  const day = promo.days[toDayKey(when)];
  if (!day || !day.enabled) return false;
  if (day.start && day.end) {
    const hhmm = when.toTimeString().slice(0, 5);
    if (hhmm < day.start || hhmm > day.end) return false;
  }
  return true;
}

// Servicio incluido (por id o por categoría) y, si ya hay un profesional
// elegido, profesional incluido. Antes de elegir profesional el chequeo de
// employeeId se omite (todavía no se sabe a quién le va a tocar).
export function isPromotionApplicable(
  promo: Promotion,
  ctx: { serviceId: string; employeeId?: string | null; category?: string | null; allowGroup?: boolean },
): boolean {
  // Las de grupo se aplican desde el flujo de reserva grupal, no como promo suelta.
  if (isGroupPromotion(promo) && !ctx.allowGroup) return false;
  const serviceMatch =
    promo.serviceIds.includes(ctx.serviceId) ||
    (!!ctx.category && promo.categoryNames.includes(ctx.category));
  if (!serviceMatch) return false;
  if (ctx.employeeId && !promo.employeeIds.includes(ctx.employeeId)) return false;
  return true;
}

export function applyPromotionDiscount(
  price: number,
  promo: Promotion | null | undefined,
): number {
  if (!promo) return price;
  const value = Number(promo.discountValue) || 0;
  const discounted =
    promo.discountType === "percent" ? price * (1 - value / 100) : price - value;
  return Math.max(0, Math.round(discounted));
}

/**
 * Precio que paga el cliente por un turno: el de lista guardado menos la promo del turno (si tiene).
 * Es la base de la seña y del cobro, igual que en la base de datos (_turno_precio_final).
 */
export function precioTurnoConPromo(turno: {
  service_price?: number | string | null;
  promotion_id?: string | null;
  promotion_snapshot?: unknown;
}): number {
  const lista = Number(turno.service_price ?? 0) || 0;
  const snap = turno.promotion_id ? (turno.promotion_snapshot as { discountType?: string; discountValue?: unknown } | null) : null;
  if (!snap || snap.discountValue == null) return lista;
  return applyPromotionDiscount(lista, snap as unknown as Promotion);
}

export type AppointmentPromotionSnapshot = { name?: string | null } | null | undefined;

// Única fuente para el label visible de promoción en Agenda (y cualquier
// otro lugar que necesite mostrarlo). Usa el nombre congelado en el propio
// turno (promotion_snapshot.name) — así sigue funcionando para cualquier
// promo futura, para cualquier profesional, y sigue mostrando el nombre
// histórico aunque la promo se borre después del catálogo. Si el turno
// tiene promotion_id pero (por ser un registro muy viejo) nunca llegó a
// guardar el snapshot, cae a "Promo" en vez de romper o no mostrar nada.
export function resolvePromotionBadgeLabel(
  promotionId: string | null | undefined,
  promotionSnapshot: AppointmentPromotionSnapshot,
): string | null {
  if (!promotionId) return null;
  const name = promotionSnapshot?.name?.trim();
  return name || "Promo";
}

// Texto único de "condiciones" para el modal ℹ️ de la Página Pública,
// armado a partir de los datos estructurados de la promo (no un campo de
// texto libre aparte que el dueño tendría que mantener sincronizado a mano).
export function formatPromotionConditions(
  promo: Promotion,
  formatMoney: (value: number) => string,
): string {
  const discount =
    promo.discountType === "percent"
      ? `${Number(promo.discountValue) || 0}% de descuento`
      : `${formatMoney(Number(promo.discountValue) || 0)} de descuento`;
  const parts = [discount];
  if (promo.hasVigencia && (promo.startDate || promo.endDate)) {
    parts.push(
      `Válido ${promo.startDate ? `desde ${promo.startDate}` : ""}${
        promo.startDate && promo.endDate ? " " : ""
      }${promo.endDate ? `hasta ${promo.endDate}` : ""}`.trim(),
    );
  }
  const enabledDays = (Object.entries(promo.days) as [DayKey, PromoDaySchedule][])
    .filter(([, d]) => d.enabled)
    .map(([key]) => key);
  if (promo.hasVigencia && enabledDays.length > 0 && enabledDays.length < 7) {
    const labels: Record<DayKey, string> = {
      sun: "Dom", mon: "Lun", tue: "Mar", wed: "Mié", thu: "Jue", fri: "Vie", sat: "Sáb",
    };
    parts.push(enabledDays.map((d) => labels[d]).join(" a "));
  }
  const remaining = getPromotionUsesRemaining(promo);
  if (remaining != null) parts.push(`${remaining} disponibles`);
  return parts.join(" · ");
}
