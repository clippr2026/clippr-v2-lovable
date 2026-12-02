import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ProfessionalProfileForm } from "@/components/auth/professional-profile-form";
import { CambiarContrasena } from "@/components/auth/cambiar-contrasena";
import { crearPerfilProfesional, useTienePerfilProfesional } from "@/lib/perfil-profesional";
import { toast } from "sonner";

export const Route = createFileRoute("/mi-perfil")({
  head: () => ({ meta: [{ title: "Mi perfil · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: MiPerfilPage,
});

// «Mi perfil»: lo tiene toda cuenta, con cualquier rol. Los datos personales (foto, nombre, datos y contraseña) son de cada
// persona; el perfil profesional (descripción, especialidades, portafolio) es opcional y no significa atender clientes.
function MiPerfilPage() {
  const { loading, session, user, profile } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);
  const [version, setVersion] = React.useState(0);
  const tieneProfesional = useTienePerfilProfesional(user?.id, version);
  const [creando, setCreando] = React.useState(false);
  async function crearProfesional() {
    if (!user) return;
    setCreando(true);
    const ok = await crearPerfilProfesional(user.id, profile?.full_name ?? "");
    setCreando(false);
    if (!ok) return toast.error("No se pudo crear tu perfil profesional. Probá de nuevo.");
    setVersion((n) => n + 1);
  }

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
        {user ? (
          <div className="space-y-5">
            <ProfessionalProfileForm modo="personal" userId={user.id} defaultName={profile?.full_name ?? ""} />
            <CambiarContrasena />
            <section className="space-y-3">
              <h2 className="cj-texto px-1 text-lg font-bold">Perfil profesional</h2>
              {tieneProfesional === null ? null : tieneProfesional ? (
                <ProfessionalProfileForm modo="profesional" userId={user.id} defaultName={profile?.full_name ?? ""} />
              ) : (
                <div className="cj-tarjeta space-y-3 p-4">
                  <p className="cj-suave text-sm">
                    Es opcional. Si realizás cortes, tratamientos u otros servicios, podés crear tu perfil profesional con descripción, especialidades y portafolio. Es independiente de tu rol, y tenerlo no significa atender clientes: eso lo autoriza el negocio.
                  </p>
                  <button type="button" onClick={() => void crearProfesional()} disabled={creando} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
                    {creando ? "Creando…" : "Crear perfil profesional"}
                  </button>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
