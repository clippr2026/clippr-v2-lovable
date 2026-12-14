// Enlace personal de un Embajador Clippr: myclippr.com/r/CÓDIGO.
// Recuerda el código en este navegador (los días que configura Clippr) y lleva al registro de un negocio,
// donde aparece «Te recomendó …». Un código inexistente o suspendido no se guarda.
import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { infoCodigo, recordarCodigo } from "@/lib/embajador";

export const Route = createFileRoute("/r/$codigo")({
  head: () => ({ meta: [{ title: "Clippr" }, { name: "robots", content: "noindex" }] }),
  component: EnlaceEmbajador,
});

function EnlaceEmbajador() {
  const { codigo } = Route.useParams();
  const navigate = useNavigate();
  React.useEffect(() => {
    let vivo = true;
    void infoCodigo(codigo).then((r) => {
      if (!vivo) return;
      if (r.valido && r.codigo) recordarCodigo(r.codigo, r.dias_vigencia ?? 30);
      navigate({ to: "/crear-cuenta", search: { tipo: "negocio" }, replace: true });
    });
    return () => {
      vivo = false;
    };
  }, [codigo, navigate]);
  return <div className="min-h-dvh bg-background" />;
}
