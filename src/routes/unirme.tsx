import { createFileRoute } from "@tanstack/react-router";
import { UnirmePagina } from "@/components/equipo/unirme-pagina";

// Invitación al equipo: /unirme?c=CÓDIGO
export const Route = createFileRoute("/unirme")({
  validateSearch: (search: Record<string, unknown>): { c?: string } => ({ c: typeof search.c === "string" ? search.c : undefined }),
  head: () => ({
    meta: [
      { title: "Invitación al equipo · Clippr" },
      { name: "robots", content: "noindex" },
      { name: "description", content: "Te invitaron a sumarte a un equipo en Clippr. Entrá para aceptar la invitación." },
      { property: "og:title", content: "Te invitaron a sumarte al equipo · Clippr" },
      { property: "og:description", content: "Entrá con este enlace para aceptar la invitación." },
      { name: "twitter:title", content: "Te invitaron a sumarte al equipo · Clippr" },
      { name: "twitter:description", content: "Entrá con este enlace para aceptar la invitación." },
    ],
  }),
  component: () => <UnirmePagina codigo={Route.useSearch().c} />,
});
