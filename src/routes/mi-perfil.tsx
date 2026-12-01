import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { StartShell } from "@/components/auth/start-shell";
import { ProfessionalProfileForm } from "@/components/auth/professional-profile-form";

export const Route = createFileRoute("/mi-perfil")({
  head: () => ({ meta: [{ title: "Mi perfil · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: MiPerfilPage,
});

// «Mi perfil» de quien trabaja en un negocio: sus datos personales los edita cada persona.
function MiPerfilPage() {
  const { loading, session, user, profile } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  return (
    <StartShell
      solido
      header={
        <div className="-mx-5 -mt-6 flex items-center gap-3 border-b border-white/10 bg-black/70 px-4 py-3 backdrop-blur">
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
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.06]"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="font-display text-xl font-semibold">Mi perfil</h1>
        </div>
      }
    >
      {user ? (
        <ProfessionalProfileForm userId={user.id} defaultName={profile?.full_name ?? ""} />
      ) : null}
    </StartShell>
  );
}
