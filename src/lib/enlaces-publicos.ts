// Enlaces cortos: myclippr.com/<negocio> y myclippr.com/<negocio>/<profesional>.

/** Primer tramo de las pantallas de la app (con sesión). */
export const RUTAS_APP = [
  "advisor", "advisorl", "agenda", "api", "appointments", "cash-register", "cash-register-liquidaciones-compacto", "clients", "clippr",
  "dashboard", "fichaje-kiosco", "fichar", "inventory", "marketing", "mi-perfil", "privacidad", "professionals", "recomenda-y-gana", "reembolsos", "reports", "services", "settings", "terminos", "unirme",
];
/** Primer tramo de las pantallas para clientes y de ingreso («r» = enlace de embajador). «auro-stylo» no está: es el enlace corto de ese local. */
export const RUTAS_PUBLICAS = [
  "bienvenida", "bolsa-de-trabajo", "crear-cuenta", "empezar", "gestion", "landing-demo", "fidelizacion", "login", "negocio", "opinar", "r", "reservar", "reset-password", "set-password", "sin-acceso", "tarjeta",
];
// Carpetas y archivos que se sirven desde la raíz.
const ARCHIVOS = ["assets", "bolsa", "email-icons", "pwa"];
const RESERVADOS = new Set([...RUTAS_APP, ...RUTAS_PUBLICAS, ...ARCHIVOS]);

const FORMA = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** ¿Este nombre de local puede ir directo después del dominio sin chocar con una pantalla? */
export const puedeEnlaceCorto = (slug: string) => FORMA.test(slug) && slug.length <= 80 && !RESERVADOS.has(slug);

export const enlaceNegocio = (origen: string, slug: string) => `${origen}/${puedeEnlaceCorto(slug) ? "" : "negocio/"}${encodeURIComponent(slug)}`;

export const enlaceCortoProfesional = (origen: string, slug: string, profesional: string) => `${origen}/${slug}/${profesional}`;

/** Local de una dirección corta (para la app instalable). */
export function slugDeRutaCorta(pathname: string): string | null {
  const [primero, , sobra] = pathname.split("/").filter(Boolean);
  if (!primero || sobra) return null;
  const slug = primero.toLowerCase();
  return puedeEnlaceCorto(slug) ? slug : null;
}

/** Nombre de enlace que puede elegir cada profesional (misma regla que la base). */
export const nombreDeEnlaceValido = (texto: string) => FORMA.test(texto) && texto.length >= 2 && texto.length <= 30;
export const limpiarNombreDeEnlace = (texto: string) =>
  texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 30);
