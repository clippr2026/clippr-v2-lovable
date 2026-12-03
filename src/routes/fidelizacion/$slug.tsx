import { createFileRoute } from "@tanstack/react-router";
import { ProgramaPublico } from "@/components/fidelizacion/paginas-publicas";

// QR permanente del programa de fidelización de un negocio.
export const Route = createFileRoute("/fidelizacion/$slug")({
  head: () => ({ meta: [{ title: "Tarjeta de fidelización · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: () => <ProgramaPublico slug={Route.useParams().slug} />,
});
