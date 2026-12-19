// Campos de dinero: se guarda solo el número (sin puntos) y se muestra con punto de miles (12.000).

/** Deja solo los dígitos de lo que se escribió («12.000» → «12000»). */
export function soloDigitos(v: string): string {
  return v.replace(/\D/g, "").slice(0, 10);
}

/** Muestra un monto guardado como dígitos con punto de miles («12000» → «12.000»; vacío queda vacío). */
export function conPuntos(v: string | number | null | undefined): string {
  const d = String(v ?? "").replace(/\D/g, "");
  if (!d) return "";
  return Number(d).toLocaleString("es-AR", { maximumFractionDigits: 0 });
}

/** Igual, pero acepta un signo menos adelante y centavos con coma («-12000,5» → «-12.000,5»). Se lee con parseMoneyInput. */
export function conPuntosYSigno(v: string): string {
  const [entero = "", ...resto] = v.split(",");
  const signo = v.trimStart().startsWith("-") ? "-" : "";
  const centavos = resto.length ? `,${resto.join("").replace(/\D/g, "").slice(0, 2)}` : "";
  return `${signo}${conPuntos(soloDigitos(entero))}${centavos}`;
}
