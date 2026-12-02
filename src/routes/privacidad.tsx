import { createFileRoute } from "@tanstack/react-router";
import { DocumentoLegalPagina } from "@/components/legal/documento-legal";
import { PRIVACIDAD } from "@/lib/legal/privacidad";

export const Route = createFileRoute("/privacidad")({
  head: () => ({ meta: [{ title: "Política de privacidad — Clippr" }, { name: "description", content: PRIVACIDAD.descripcion }] }),
  component: () => <DocumentoLegalPagina doc={PRIVACIDAD} />,
});
