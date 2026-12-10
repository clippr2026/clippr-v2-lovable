import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import type { ApiFormulario } from "@/components/auth/professional-profile-form";
import { MiPerfilContenido } from "@/components/auth/mi-perfil-contenido";

export const Route = createFileRoute("/mi-perfil")({
  head: () => ({ meta: [{ title: "Mi perfil · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: MiPerfilPage,
});

// «Mi perfil»: lo tiene toda cuenta, con cualquier rol. Los datos personales (foto, nombre y datos) son de cada
// persona; el perfil profesional (descripción, especialidades, portafolio) es opcional y no significa atender clientes.
function MiPerfilPage() {
  const { loading, session, user, profile } = useAuth();
  const navigate = useNavigate();
  const apiPersonal = React.useRef<ApiFormulario | null>(null);
  const apiProfesional = React.useRef<ApiFormulario | null>(null);
  const [sucioPersonal, setSucioPersonal] = React.useState(false);
  const [sucioProfesional, setSucioProfesional] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  // Primera vez que entra a su cuenta (viene de la invitación): completa su perfil y recién después va a su pantalla de inicio.
  const primeraVez = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("inicio") === "1";
  const inicio = profile?.role === "profesional" ? "/professionals" : "/dashboard";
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
              if (primeraVez) {
                e.preventDefault();
                window.location.assign(inicio);
              } else if (window.history.length > 1) {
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
        {user ? (
          <>
            <MiPerfilContenido
              userId={user.id}
              defaultName={profile?.full_name ?? ""}
              sinBotones
              registrarPersonal={(api) => {
                apiPersonal.current = api;
                setSucioPersonal(api.sucio);
              }}
              registrarProfesional={(api) => {
                apiProfesional.current = api;
                setSucioProfesional(api.sucio);
              }}
            />
            {/* Un solo botón para todo lo de la pantalla. */}
            <button
              type="button"
              disabled={guardando || !(sucioPersonal || sucioProfesional)}
              onClick={async () => {
                setGuardando(true);
                const a = await (apiPersonal.current?.guardar() ?? Promise.resolve(true));
                const b = a ? await (apiProfesional.current?.guardar() ?? Promise.resolve(true)) : false;
                setGuardando(false);
                if (a && b) {
                  toast.success("Perfil guardado");
                  if (primeraVez) window.location.assign(inicio);
                }
              }}
              className="pr-guardar mt-4 h-12 w-full rounded-full text-base font-bold disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar perfil"}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
