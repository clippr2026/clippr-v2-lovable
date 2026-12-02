import { createFileRoute } from "@tanstack/react-router";
import { DocumentoLegalPagina } from "@/components/legal/documento-legal";
import { REEMBOLSOS } from "@/lib/legal/reembolsos";

export const Route = createFileRoute("/reembolsos")({
  head: () => ({ meta: [{ title: "Reembolsos y cancelaciones — Clippr" }, { name: "description", content: REEMBOLSOS.descripcion }] }),
  component: () => <DocumentoLegalPagina doc={REEMBOLSOS} />,
});
