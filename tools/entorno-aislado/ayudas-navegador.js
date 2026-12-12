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
