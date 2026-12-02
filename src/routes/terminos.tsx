import { createFileRoute } from "@tanstack/react-router";
import { DocumentoLegalPagina } from "@/components/legal/documento-legal";
import { TERMINOS } from "@/lib/legal/terminos";

export const Route = createFileRoute("/terminos")({
  head: () => ({ meta: [{ title: "Términos y condiciones — Clippr" }, { name: "description", content: TERMINOS.descripcion }] }),
  component: () => <DocumentoLegalPagina doc={TERMINOS} />,
});
