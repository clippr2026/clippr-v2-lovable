import { createFileRoute } from "@tanstack/react-router";
import { TarjetaPublica } from "@/components/fidelizacion/paginas-publicas";

// Enlace personal de la tarjeta de fidelización (llega por correo o al verificar el QR).
export const Route = createFileRoute("/tarjeta/$token")({
  validateSearch: (search: Record<string, unknown>): { baja?: string } => ({ baja: search.baja != null ? String(search.baja) : undefined }),
  head: () => ({ meta: [{ title: "Mi tarjeta de fidelización · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: () => <TarjetaPublica token={Route.useParams().token} baja={Route.useSearch().baja === "1"} />,
});
