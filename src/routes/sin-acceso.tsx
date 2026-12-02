import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut, ShieldOff } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { StartShell } from "@/components/auth/start-shell";
import { IngresarCodigo } from "@/components/equipo/ingresar-codigo";

export const Route = createFileRoute("/sin-acceso")({
  head: () => ({ meta: [{ title: "Sin acceso a un negocio · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: SinAcceso,
});

// Cuenta activa que hoy no pertenece a ningún negocio y no tiene perfil profesional propio.
function SinAcceso() {
  const { loading, session, businessId, signOut } = useAuth();
  const navigate = useNavigate();
  React.useEffect(() => {
    if (loading) return;
    if (!session) navigate({ to: "/login", replace: true });
    else if (businessId) navigate({ to: "/dashboard", replace: true });
  }, [loading, session, businessId, navigate]);

  return (
    <StartShell solido>
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl pr-campo cj-violeta">
        <ShieldOff className="h-8 w-8" />
      </div>
      <h1 className="cj-texto mt-4 text-center text-2xl font-bold">Sin acceso a un negocio</h1>
      <p className="cj-suave mt-2 text-center text-base">
        Tu cuenta sigue activa, pero hoy no pertenecés a ningún negocio. Ingresá el código de una invitación o escaneá su QR para sumarte.
      </p>
      <div className="mt-6">
        <IngresarCodigo />
      </div>
      <button type="button" onClick={() => void signOut()} className="cj-suave mx-auto mt-6 inline-flex h-11 items-center gap-2 text-sm font-semibold">
        <LogOut className="h-4 w-4" /> Cerrar sesión
      </button>
    </StartShell>
  );
}
