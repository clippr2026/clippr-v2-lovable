import { createFileRoute } from "@tanstack/react-router";
import { UnirmePagina } from "@/components/equipo/unirme-pagina";

// Invitación al equipo: /unirme?c=CÓDIGO
export const Route = createFileRoute("/unirme")({
  validateSearch: (search: Record<string, unknown>): { c?: string } => ({ c: typeof search.c === "string" ? search.c : undefined }),
  head: () => ({ meta: [{ title: "Invitación al equipo · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: () => <UnirmePagina codigo={Route.useSearch().c} />,
});
