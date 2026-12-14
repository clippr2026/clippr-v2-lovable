import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PanelEmbajador } from "@/components/embajador/panel-embajador";

export const Route = createFileRoute("/recomenda-y-gana")({
  head: () => ({ meta: [{ title: "Recomendá y ganá · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: RecomendaYGanaPage,
});

// «Recomendá y ganá» desde el menú de la cuenta: para quien no tiene Configuración ni Mi Panel.
// Es exactamente el mismo panel de los otros accesos; no depende del rol ni de los permisos.
function RecomendaYGanaPage() {
  const { loading, session, profile } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);
  const inicio = profile?.role === "profesional" ? "/professionals" : "/dashboard";

  return (
    <div className="cj-hoja cj-texto min-h-dvh">
      <div className="cj-linea sticky top-0 z-20 border-b">
        <div className="cj-hoja mx-auto flex max-w-md items-center gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top,0px)+12px)]">
          <button
            type="button"
            aria-label="Volver"
            onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign(inicio))}
            className="pr-opcion grid h-10 w-10 shrink-0 place-items-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="cj-texto font-display text-xl font-semibold">Recomendá y ganá</h1>
        </div>
      </div>
      <div className="mx-auto max-w-md px-4 py-4">{session ? <PanelEmbajador titulo={false} /> : null}</div>
    </div>
  );
}
