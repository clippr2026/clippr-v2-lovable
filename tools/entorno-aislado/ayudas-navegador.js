// Ayudas para probar la app del entorno aislado desde la consola del navegador (http://localhost:8090).
// Pegar en la consola (o inyectar con la herramienta de navegador) después de cada recarga.
// Solo funcionan contra la API local 127.0.0.1:54399.
window.__API = "http://127.0.0.1:54399";
window.__s = (ms) => new Promise((r) => setTimeout(r, ms));
// Entrar como cualquier usuario de la copia (crea una sesión local falsa; no toca producción).
window.__entrar = async (uid, destino = "/settings?section=apariencia") => {
  const ses = await (await fetch(`${__API}/local/sesion?uid=${uid}`)).json();
  localStorage.setItem("clippr_session", JSON.stringify(ses));
  setTimeout(() => (location.href = destino), 50);
  return "ok";
};
// Sucursal elegida en el selector de la cabecera.
window.__actual = () => [...document.querySelectorAll("button")].map((x) => x.innerText.trim()).find((x) => /^Sucursal /.test(x));
// Cambiar de sucursal con el selector, como un usuario.
window.__suc = async (nombre) => {
  const b = [...document.querySelectorAll("button")].find((x) => /^Sucursal /.test(x.innerText.trim()) && x.closest("header,nav,aside"));
  if (!b) return "sin selector";
  if (b.innerText.trim() === nombre) return "ya";
  b.click();
  await __s(300);
  const o = [...document.querySelectorAll("[role=option],[role=menuitem],[role=menuitemradio]")].find((x) => x.innerText.trim().startsWith(nombre));
  if (!o) return "sin opcion";
  (o.querySelector("button") || o).click();
  return "ok";
};
// Ir a una sección de Configuración por su nombre en el menú lateral.
window.__sec = async (nombre) => {
  const b = [...document.querySelectorAll("aside button, aside a, nav button")].find((x) => x.innerText.trim() === nombre);
  if (!b) return "no " + nombre;
  b.click();
  return "ok";
};
// Escribir en un campo controlado por React.
window.__set = (el, v) => {
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
// Simular fallas de lectura: __falla("business_settings", 5, "500"|"red"|"401"); n=0 la quita.
window.__falla = (tabla, n = 1, modo = "500") => fetch(`${__API}/local/falla?tabla=${tabla}&n=${n}&modo=${modo}`).then((r) => r.text());
// Avisos (toasts) visibles.
window.__toasts = () => [...document.querySelectorAll("[data-sonner-toast]")].map((x) => x.innerText).join(" | ");
// Completar un campo de texto como si se tipeara (React).
window.__tipear = (input, valor) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
// Alta de un integrante desde su enlace de invitación (formulario real de /unirme). Llamar estando en /unirme?c=...
window.__unirme = async (nombre, correo, clave) => {
  const b = (t) => [...document.querySelectorAll("button,a")].find((x) => x.innerText.trim().startsWith(t));
  b("Crear mi cuenta").click();
  await __s(1500);
  const campos = [...document.querySelectorAll("input")];
  __tipear(campos.find((i) => i.placeholder === "Nombre y apellido"), nombre);
  __tipear(campos.find((i) => i.type === "email"), correo);
  __tipear(campos.find((i) => i.type === "password"), clave);
  b("No, por ahora")?.click();
  document.querySelectorAll("input[type=checkbox]").forEach((c) => { if (!c.checked) c.click(); });
  await __s(300);
  [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === "Crear mi cuenta").click();
  await __s(4000);
  return document.body.innerText.slice(0, 300);
};
// Ingresar con correo y contraseña desde /login.
window.__login = async (correo, clave) => {
  const campos = [...document.querySelectorAll("input")];
  __tipear(campos.find((i) => i.type === "email"), correo);
  __tipear(campos.find((i) => i.type === "password"), clave);
  await __s(200);
  [...document.querySelectorAll("button")].find((x) => x.innerText.trim() === "Ingresar").click();
  return "ok";
};
// Salir (borra la sesión local).
window.__salir = () => { Object.keys(localStorage).filter((k) => k === "clippr_session" || k.startsWith("sb-") || k.includes("auth")).forEach((k) => localStorage.removeItem(k)); return "ok"; };
// Cuántas filas de cada tabla puede leer la sesión actual de un negocio dado (prueba de separación de datos).
window.__filas = async (businessId, tablas) => {
  const ses = JSON.parse(localStorage.getItem("clippr_session") || "null");
  const h = { apikey: "x", Authorization: "Bearer " + ses?.access_token, Prefer: "count=exact" };
  const out = {};
  for (const t of tablas) {
    const r = await fetch(`${__API}/rest/v1/${t}?select=*&business_id=eq.${businessId}&limit=1`, { headers: h });
    const cr = r.headers.get("Content-Range");
    out[t] = r.ok ? Number((cr || "/0").split("/")[1] || 0) : "error " + r.status;
  }
  return out;
};
// Informe por rol: menú visible y filas legibles de Auro Stylo y del negocio de prueba.
window.__informe = async (nuevo) => {
  const menu = [...document.querySelectorAll("header a, header button, nav a")].map((x) => x.innerText.trim()).filter((t) => t && t.length < 20);
  const AURO = "448c52ad-288b-4c69-8de4-833880762ff1";
  const T = ["clients", "appointments", "payments", "commission_records", "price_catalog", "team_members", "branches", "business_settings", "caja_cierres", "settlement_runs", "expenses", "employees"];
  return JSON.stringify({ ruta: location.pathname, menu: [...new Set(menu)].join(","), auro: await __filas(AURO, T), nuevo: await __filas(nuevo, T) });
};
// Recorre pantallas en un iframe y anota si cargan, qué muestran y si aparece algún error visible.
window.__recorrer = async (rutas, espera = 6000) => {
  const res = {};
  for (const r of rutas) {
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;left:0;top:0;width:1280px;height:900px;opacity:0;pointer-events:none";
    f.src = r;
    document.body.appendChild(f);
    await __s(espera);
    const d = f.contentDocument;
    const t = (d?.querySelector("main")?.innerText || d?.body?.innerText || "").replace(/\s+/g, " ");
    res[r] = { ruta: f.contentWindow?.location.pathname, error: /error|no se pudo|algo salió mal|sin acceso/i.test(t) ? t.match(/.{0,60}(error|no se pudo|algo salió mal|sin acceso).{0,60}/i)?.[0] : null, texto: t.slice(0, 140) };
    f.remove();
  }
  return res;
};
