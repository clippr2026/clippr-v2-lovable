import { createFileRoute } from "@tanstack/react-router";

// Zona aproximada de quien visita, según la conexión (Vercel la agrega en cada pedido).
// Es una pista: con datos móviles o VPN puede marcar otra ciudad. No guarda nada.
const PROVINCIAS_AR: Record<string, string> = {
  A: "Salta", B: "Buenos Aires", C: "CABA", D: "San Luis", E: "Entre Ríos", F: "La Rioja",
  G: "Santiago del Estero", H: "Chaco", J: "San Juan", K: "Catamarca", L: "La Pampa", M: "Mendoza",
  N: "Misiones", P: "Formosa", Q: "Neuquén", R: "Río Negro", S: "Santa Fe", T: "Tucumán",
  U: "Chubut", V: "Tierra del Fuego", W: "Corrientes", X: "Córdoba", Y: "Jujuy", Z: "Santa Cruz",
};

function decodificar(valor: string | null): string {
  if (!valor) return "";
  try {
    return decodeURIComponent(valor).trim();
  } catch {
    return valor.trim();
  }
}

function zonaDesdeEncabezados(h: Headers): string | null {
  const ciudad = decodificar(h.get("x-vercel-ip-city"));
  const region = decodificar(h.get("x-vercel-ip-country-region")).toUpperCase();
  const pais = decodificar(h.get("x-vercel-ip-country")).toUpperCase();
  if (!pais && !ciudad) return null;
  const zona = pais === "AR" ? PROVINCIAS_AR[region] ?? "" : pais;
  const partes = [ciudad, zona].filter((p, i, arr) => p && arr.indexOf(p) === i);
  // En CABA la ciudad suele venir como "Buenos Aires": se muestra solo "CABA".
  if (pais === "AR" && region === "C") return "CABA";
  return partes.length ? partes.join(", ").slice(0, 80) : null;
}

export const Route = createFileRoute("/api/zona")({
  server: {
    handlers: {
      GET: ({ request }) =>
        Response.json({ zona: zonaDesdeEncabezados(request.headers) }, { headers: { "Cache-Control": "no-store, max-age=0" } }),
    },
  },
});
