import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { MiPerfilContenido } from "@/components/auth/mi-perfil-contenido";
import { AparienciaSection } from "@/components/settings/apariencia-section";

export const Route = createFileRoute("/mi-perfil")({
  head: () => ({ meta: [{ title: "Mi perfil · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: MiPerfilPage,
});

// «Mi perfil»: lo tiene toda cuenta, con cualquier rol. Los datos personales (foto, nombre y datos) son de cada
// persona; el perfil profesional (descripción, especialidades, portafolio) es opcional y no significa atender clientes.
function MiPerfilPage() {
  const { loading, session, user, profile, businessId, permissions } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  return (
    <div className="cj-hoja cj-texto min-h-dvh">
      <div className="cj-linea sticky top-0 z-20 border-b">
        <div className="cj-hoja mx-auto flex max-w-md items-center gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top,0px)+12px)]">
          <Link
            to={profile?.role === "profesional" ? "/professionals" : "/dashboard"}
            aria-label="Volver"
            onClick={(e) => {
              // Vuelve a la pantalla desde la que se abrió; si se entró directo, al panel.
              if (window.history.length > 1) {
                e.preventDefault();
                window.history.back();
              }
            }}
            className="pr-opcion grid h-10 w-10 shrink-0 place-items-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="cj-texto font-display text-xl font-semibold">Mi perfil</h1>
        </div>
      </div>
      <div className="mx-auto max-w-md px-4 py-4">
        {user ? <MiPerfilContenido userId={user.id} defaultName={profile?.full_name ?? ""} /> : null}
        {/* Quien no entra a Configuración elige el tema acá (en Configuración está en Apariencia). */}
        {user && businessId && !permissions.configuracion ? (
          <div className="mt-4">
            <AparienciaSection />
          </div>
        ) : null}
      </div>
    </div>
  );
}
