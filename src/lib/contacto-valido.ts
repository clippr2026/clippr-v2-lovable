// Validación de los datos de contacto de quien reserva. Evita datos de relleno ("." o "H"), que después se
// cruzan entre clientes distintos (por ejemplo al contar faltas para pedir seña).

/** Deja solo lo que puede llevar un teléfono: números, espacios, + ( ) y guiones, con 15 números como máximo
 * (el largo máximo de un teléfono internacional): lo que se escriba de más no entra. */
export function limpiarTelefono(valor: string): string {
  let digitos = 0;
  let out = "";
  for (const ch of valor.replace(/[^0-9+()\s-]/g, "")) {
    if (/\d/.test(ch)) {
      if (digitos >= 15) continue;
      digitos++;
    }
    out += ch;
  }
  return out;
}

/** Mensaje para un teléfono que no es válido (vacío si está bien). */
export function errorTelefono(valor: string): string {
  const d = valor.replace(/\D/g, "");
  if (d.length < 8 || d.length > 15) return "El teléfono tiene que tener entre 8 y 15 números.";
  if (telefonoDeRelleno(d)) return "Ingresá un número de teléfono real (no se aceptan números como 1111111111 o 12345678).";
  return "";
}

/** Teléfono válido: entre 8 y 15 números (sin contar espacios, + ni guiones) y que no sea de relleno (1111111111, 12345678). */
export function telefonoValido(valor: string): boolean {
  const digitos = valor.replace(/\D/g, "");
  return digitos.length >= 8 && digitos.length <= 15 && !telefonoDeRelleno(digitos);
}

/** Número de relleno: todos los dígitos iguales (1111111111) o una escalera (12345678, 98765432).
 * Misma regla que la base (_telefono_de_relleno), sin contar +54, 9 ni ceros de adelante. */
export function telefonoDeRelleno(valor: string): boolean {
  let d = valor.replace(/\D/g, "").replace(/^0+/, "");
  if (d.startsWith("549") && d.length >= 12) d = d.slice(3);
  else if (d.startsWith("54") && d.length >= 12) d = d.slice(2);
  else if (d.startsWith("9") && d.length === 11) d = d.slice(1);
  d = d.replace(/^0+/, "");
  if (d.length === 0) return false;
  if (/^(\d)\1+$/.test(d)) return true;
  return d.length >= 8 && ("01234567890123456789".includes(d) || "98765432109876543210".includes(d));
}

/** Correo válido: algo@dominio.ext, sin espacios. */
export function emailValido(valor: string): boolean {
  return valor.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());
}

/** Nombre o apellido real: de 2 a 40 caracteres, con al menos 2 letras y sin números ni símbolos raros. */
export function nombreValido(valor: string): boolean {
  const v = valor.trim();
  return v.length >= 2 && v.length <= 40 && /^[\p{L}][\p{L}\s'.-]*$/u.test(v) && (v.match(/\p{L}/gu)?.length ?? 0) >= 2;
}

/**
 * Link de WhatsApp para un teléfono cargado a mano. WhatsApp necesita el código de país: a los números argentinos
 * sin código (10 dígitos, con 0 o 9 adelante) se les agrega 549. Devuelve null si no hay un número usable.
 */
export function whatsappHref(telefono: string | null | undefined): string | null {
  const crudo = (telefono ?? "").trim();
  let d = crudo.replace(/\D/g, "");
  if (d.length < 8) return null;
  if (crudo.startsWith("+")) {
    // Con código de país explícito: solo se completa el 9 de los celulares argentinos (+54 11… → 54 9 11…).
    if (d.startsWith("54") && !d.startsWith("549")) d = "549" + d.slice(2);
    return `https://wa.me/${d}`;
  }
  d = d.replace(/^0+/, "");
  if (d.startsWith("549") && d.length >= 12) return `https://wa.me/${d}`;
  if (d.startsWith("54") && d.length >= 12) return `https://wa.me/549${d.slice(2)}`;
  if (d.startsWith("9") && d.length === 11) return `https://wa.me/54${d}`;
  if (d.length === 10) return `https://wa.me/549${d}`;
  return `https://wa.me/${d}`;
}

/**
 * Clave para comparar teléfonos sin importar cómo se escribieron: solo números, sin los ceros de adelante y, en los
 * argentinos, sin el 54, el 549 ni el 9 inicial. "+54 9 11 5932-1511", "01159321511" y "1159321511" dan la misma clave.
 * (Misma regla que la función _telefono_clave de la base de datos.)
 */
export function claveTelefono(telefono: string | null | undefined): string {
  let d = (telefono ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.startsWith("549") && d.length >= 12) d = d.slice(3);
  else if (d.startsWith("54") && d.length >= 12) d = d.slice(2);
  else if (d.startsWith("9") && d.length === 11) d = d.slice(1);
  return d.replace(/^0+/, "");
}

const DOMINIOS_COMUNES = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "yahoo.com.ar", "hotmail.com.ar", "live.com", "icloud.com"];
const CORRECCIONES: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "hotmal.com": "hotmail.com", "homail.com": "hotmail.com", "hotamil.com": "hotmail.com",
  "outlok.com": "outlook.com", "yaho.com": "yahoo.com",
};

/** Si el correo tiene un error de tipeo común en el dominio («hotmail.con»), devuelve el correo corregido. */
export function sugerenciaCorreo(valor: string): string | null {
  const v = valor.trim().toLowerCase();
  const at = v.lastIndexOf("@");
  if (at < 1) return null;
  const usuario = v.slice(0, at);
  let dominio = v.slice(at + 1);
  if (DOMINIOS_COMUNES.includes(dominio)) return null;
  dominio = dominio.replace(/\.(con|cmo|ocm|vom|xom|co)$/, ".com").replace(/\.com\.(ra|rg)$/, ".com.ar");
  dominio = CORRECCIONES[dominio] ?? dominio;
  const final = `${usuario}@${dominio}`;
  return final !== v && DOMINIOS_COMUNES.includes(dominio) ? final : null;
}
