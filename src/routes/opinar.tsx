import { createFileRoute } from "@tanstack/react-router";
import { OpinarPagina } from "@/components/opinar-pagina";

// Enlace personal que llega por correo después de un turno: /opinar?t=…
export const Route = createFileRoute("/opinar")({
  validateSearch: (search: Record<string, unknown>): { t?: string } => ({ t: typeof search.t === "string" ? search.t : undefined }),
  head: () => ({ meta: [{ title: "Dejá tu opinión · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: () => <OpinarPagina token={Route.useSearch().t} />,
});
