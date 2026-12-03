// Fidelización: correo de la tarjeta de sellos y código para verla desde el QR.
// La base decide qué se manda y a quién (fidelizacion_correos_pendientes); acá solo se arma y se envía.
import { clipprSender, CLIPPR_FROM_EMAIL } from "./email-templates.ts";

const APP_ORIGIN = "https://myclippr.com";

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

export type RecompensaConfig = { visita: number; tipo: string; valor: number | null; descripcion: string };
export type Negocio = { nombre: string; slug: string | null; logo: string | null; branding: Record<string, any> };
export type CorreoTarjeta = {
  id: string;
  tipo: "activada" | "sello" | "recompensa" | "tarjeta";
  email: string;
  cliente: string;
  token: string;
  negocio: Negocio;
  business_email: string | null;
  programa: { visitas: number; recompensa: string; recompensas?: RecompensaConfig[]; diseno: Record<string, any> };
  estado: {
    sellos: number;
    disponibles: Array<{ descripcion: string; posicion?: number; final?: boolean }>;
    usadas?: number[];
    total_sellos: number;
  };
  valido: boolean;
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const color = (v: unknown, fb: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fb);
const claro = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

export const enlaceTarjeta = (token: string) => `${APP_ORIGIN}/tarjeta/${encodeURIComponent(token)}`;

function textos(c: CorreoTarjeta) {
  const disponibles = c.estado.disponibles?.length ?? 0;
  if (c.tipo === "recompensa")
    return {
      asunto: "¡Tenés una recompensa!",
      titulo: "¡Tenés una recompensa!",
      bajada: `En tu próxima visita podés usar: ${c.estado.disponibles.map((d) => d.descripcion).join(" y ")}.`,
    };
  if (c.tipo === "activada")
    return {
      asunto: `Tu tarjeta de ${c.negocio.nombre} ya está activa`,
      titulo: "¡Tu tarjeta ya está activa!",
      bajada: c.estado.sellos > 0 ? "Sumaste tu primer sello. Gracias por elegirnos." : "Cada visita suma un sello.",
    };
  if (c.tipo === "sello") return { asunto: "¡Sumaste un sello!", titulo: "¡Sumaste un sello!", bajada: "Gracias por elegirnos." };
  return { asunto: `Tu tarjeta de ${c.negocio.nombre}`, titulo: "Tu tarjeta de fidelización", bajada: disponibles > 0 ? "Tenés una recompensa esperándote." : "Así va tu tarjeta." };
}

const etiqueta = (r: RecompensaConfig) =>
  r.tipo === "porcentaje" ? `${r.valor ?? 0}%` : r.tipo === "monto" ? `$${Math.round((r.valor ?? 0) / 1000)}K` : r.tipo === "servicio" ? "GRATIS" : "&#127873;";

export function correoTarjeta(c: CorreoTarjeta): { subject: string; html: string } {
  const visitas = Math.max(2, Number(c.programa.visitas) || 8);
  const recompensas = (c.programa.recompensas?.length ? c.programa.recompensas : [{ visita: visitas, tipo: "servicio", valor: null, descripcion: c.programa.recompensa }])
    .slice()
    .sort((a, b) => a.visita - b.visita);
  const disponibles = c.estado.disponibles ?? [];
  // Con la final recién habilitada la tarjeta nueva está vacía: se muestra la anterior completa.
  const finalLista = disponibles.some((d) => d.final);
  const marcados = finalLista && c.estado.sellos === 0 ? visitas - 1 : Math.min(visitas, c.estado.sellos);
  const listas = finalLista && c.estado.sellos === 0 ? [visitas] : disponibles.filter((d) => !d.final).map((d) => d.posicion ?? 0);
  const usadas = finalLista && c.estado.sellos === 0 ? [] : (c.estado.usadas ?? []);
  const principal = color(c.programa.diseno?.color ?? c.negocio.branding?.colors?.primary, "#7c3aed");
  const letraBoton = claro(principal) ? "#0b0818" : "#ffffff";
  const tarjetaOscura = c.programa.diseno?.fondo !== "claro";
  const fondoTarjeta = tarjetaOscura ? "#17141f" : "#f6f3ff";
  const textoTarjeta = tarjetaOscura ? "#ffffff" : "#17141f";
  const suaveTarjeta = tarjetaOscura ? "#b9b4c7" : "#5b5670";
  const casilla = tarjetaOscura ? "#24202f" : "#ffffff";
  const bordeCasilla = tarjetaOscura ? "#3a3448" : "#ddd6fe";
  const nombreNegocio = (c.programa.diseno?.nombre as string) || c.negocio.nombre;
  const lema = (c.programa.diseno?.lema as string) || "Tarjeta de fidelización";
  const conLogo = c.programa.diseno?.logo !== false && !!c.negocio.logo;
  const t = textos(c);
  const porFila = visitas > 8 ? 5 : 4;

  const filas: string[] = [];
  for (let i = 0; i < visitas; i += porFila) {
    const celdas: string[] = [];
    for (let j = i; j < Math.min(i + porFila, visitas); j++) {
      const n = j + 1;
      const lleno = n <= marcados;
      const r = recompensas.find((x) => x.visita === n);
      const lista = listas.includes(n);
      const contenido = lleno ? "&#10003;" : r ? etiqueta(r) : String(n);
      const fondo = lleno ? principal : lista ? "#d1fae5" : casilla;
      const borde = lleno ? principal : lista ? "#10b981" : r ? principal : bordeCasilla;
      const letra = lleno ? "#ffffff" : lista ? "#047857" : r ? principal : suaveTarjeta;
      celdas.push(
        `<td width="${Math.floor(100 / porFila)}%" style="padding:3px"><div style="height:46px;line-height:46px;border-radius:12px;text-align:center;font-size:${r && !lleno ? 12 : 18}px;font-weight:800;color:${letra};background:${fondo};border:1px ${r && !lleno && !lista ? "dashed" : "solid"} ${borde}">${contenido}</div></td>`,
      );
    }
    filas.push(`<tr>${celdas.join("")}</tr>`);
  }

  const lineasRecompensas = recompensas
    .map((r) => {
      const estado = listas.includes(r.visita) ? "Disponible" : usadas.includes(r.visita) ? "Usada" : r.visita === visitas ? "Final" : "";
      return `<tr><td style="color:${textoTarjeta};font-size:15px;font-weight:700;padding:3px 0">${r.visita}.ª visita: ${esc(r.descripcion)}</td><td align="right" style="color:${estado === "Disponible" ? "#10b981" : principal};font-size:12px;font-weight:700;white-space:nowrap">${estado}</td></tr>`;
    })
    .join("");
  const proxima = recompensas.find((r) => r.visita - 1 > c.estado.sellos);
  const linea = disponibles.length
    ? `¡Ya podés usar: ${disponibles.map((d) => d.descripcion).join(" y ")}!`
    : proxima
      ? `Te ${proxima.visita - 1 - c.estado.sellos === 1 ? "falta 1 visita" : `faltan ${proxima.visita - 1 - c.estado.sellos} visitas`} para: ${proxima.descripcion}.`
      : "";
  const reservar = c.negocio.slug ? `${APP_ORIGIN}/reservar/${encodeURIComponent(c.negocio.slug)}` : null;

  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f1f3f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:22px;padding:26px 20px;text-align:center">
<tr><td>
${conLogo ? `<img src="${esc(c.negocio.logo)}" width="64" height="64" alt="" style="border-radius:16px;object-fit:cover;margin-bottom:8px">` : `<div style="font-size:34px;line-height:1">&#127873;</div>`}
<h1 style="margin:10px 0 4px;color:#0f172a;font-size:24px;line-height:1.25">${esc(t.titulo)}</h1>
<p style="margin:0 0 18px;color:#334155;font-size:16px">${esc(c.cliente ? `${c.cliente}, ${t.bajada.charAt(0).toLowerCase()}${t.bajada.slice(1)}` : t.bajada)}</p>
<div style="background:${fondoTarjeta};border-radius:20px;padding:20px 16px;text-align:left">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><div style="color:${textoTarjeta};font-size:22px;font-weight:800;text-transform:uppercase;letter-spacing:.3px">${esc(nombreNegocio)}</div>
<div style="color:${suaveTarjeta};font-size:13px;margin-top:2px">${esc(lema)}</div></td>
<td align="right" style="color:${principal};font-size:26px;font-weight:800;white-space:nowrap">${marcados}/${visitas}</td>
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px">${filas.join("")}</table>
<div style="border-top:1px solid ${bordeCasilla};margin:16px 0 12px"></div>
<div style="color:${suaveTarjeta};font-size:12px;font-weight:700;letter-spacing:.8px">TUS RECOMPENSAS</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">${lineasRecompensas}</table>
${linea ? `<div style="color:${principal};font-size:15px;margin-top:8px">${esc(linea)}</div>` : ""}
</div>
<a href="${esc(enlaceTarjeta(c.token))}" style="display:block;margin-top:18px;background:${principal};color:${letraBoton};text-decoration:none;font-weight:700;font-size:16px;border-radius:14px;padding:14px 20px">Ver mi tarjeta</a>
${reservar ? `<a href="${esc(reservar)}" style="display:block;margin-top:10px;border:1px solid #e2e8f0;color:#0f172a;text-decoration:none;font-weight:700;font-size:16px;border-radius:14px;padding:13px 20px">Reservar próximo turno</a>` : ""}
<p style="margin:16px 0 0;color:#64748b;font-size:12px">Programa de fidelización · Powered by Clippr</p>
<p style="margin:6px 0 0;font-size:11px"><a href="${esc(enlaceTarjeta(c.token))}?baja=1" style="color:#94a3b8">No quiero recibir más estos correos</a></p>
</td></tr></table>
</td></tr></table></body></html>`;
  return { subject: t.asunto, html };
}

export function correoCodigo(p: { codigo: string; negocio: Negocio }): { subject: string; html: string } {
  const principal = color(p.negocio.branding?.colors?.primary, "#7c3aed");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f1f3f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:420px;background:#ffffff;border-radius:22px;padding:26px 20px;text-align:center"><tr><td>
<div style="color:#64748b;font-size:14px;font-weight:600">${esc(p.negocio.nombre)}</div>
<h1 style="margin:12px 0 6px;color:#0f172a;font-size:22px">Tu código para ver tu tarjeta</h1>
<div style="margin:16px 0;font-size:34px;font-weight:800;letter-spacing:8px;color:${principal}">${esc(p.codigo)}</div>
<p style="margin:0;color:#64748b;font-size:13px;line-height:1.5">Vence en 15 minutos. Si no lo pediste, ignorá este correo.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: `${p.codigo} es tu código de ${p.negocio.nombre}`, html };
}

async function enviarResend(enviar: typeof fetch, resendKey: string, desde: string, para: string, responder: string, correo: { subject: string; html: string }) {
  return await enviar("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: desde, to: [para], reply_to: [responder], subject: correo.subject, html: correo.html }),
  });
}

export async function enviarCodigo(opciones: { rpc: Rpc; resendKey: string; slug: string; email: string; enviar?: typeof fetch }) {
  const { data, error } = await opciones.rpc("fidelizacion_codigo_crear", { p_slug: opciones.slug, p_email: opciones.email });
  if (error) throw new Error(error.message);
  const d = data as { codigo: string; email: string; negocio: Negocio } | null;
  // Sin código (límite, programa inactivo o correo inválido): no se avisa nada distinto al navegador.
  if (!d?.codigo) return false;
  const res = await enviarResend(opciones.enviar ?? fetch, opciones.resendKey, clipprSender(d.negocio.nombre), d.email, CLIPPR_FROM_EMAIL, correoCodigo(d));
  if (!res.ok) throw new Error(`Resend ${res.status}`);
  return true;
}

export async function enviarCorreosTarjeta(opciones: { rpc: Rpc; resendKey: string; enviar?: typeof fetch; pausa?: (ms: number) => Promise<void> }) {
  const enviar = opciones.enviar ?? fetch;
  const pausa = opciones.pausa ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const resultado = { pendientes: 0, enviados: 0, fallidos: 0, salteados: 0 };
  const { data, error } = await opciones.rpc("fidelizacion_correos_pendientes", { p_limit: 20 });
  if (error) throw new Error(error.message);
  const lista = (data ?? []) as CorreoTarjeta[];
  resultado.pendientes = lista.length;
  for (const c of lista) {
    // Programa pausado, sin correo o dado de baja mientras esperaba: se descarta sin enviar.
    if (!c.valido) {
      await opciones.rpc("fidelizacion_correo_listo", { p_id: c.id, p_enviado: true });
      resultado.salteados++;
      continue;
    }
    try {
      const res = await enviarResend(enviar, opciones.resendKey, clipprSender(c.negocio.nombre), c.email, c.business_email || CLIPPR_FROM_EMAIL, correoTarjeta(c));
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 401 && res.status !== 403)) {
        // Un correo mal escrito (4xx) no se reintenta.
        await opciones.rpc("fidelizacion_correo_listo", { p_id: c.id, p_enviado: true });
        if (res.ok) resultado.enviados++;
        else resultado.fallidos++;
      } else throw new Error(`Resend ${res.status}`);
    } catch (e) {
      resultado.fallidos++;
      console.error("correo de fidelización", c.id, (e as Error).message);
      await opciones.rpc("fidelizacion_correo_listo", { p_id: c.id, p_enviado: false });
    }
    await pausa(600);
  }
  return resultado;
}
