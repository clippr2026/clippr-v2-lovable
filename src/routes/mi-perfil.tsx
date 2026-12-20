import * as React from "react";
import { createFileRoute, Link, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, KeyRound } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import type { ApiFormulario } from "@/components/auth/professional-profile-form";
import { MiPerfilContenido } from "@/components/auth/mi-perfil-contenido";
import { VentanaAcceso } from "@/components/seguridad/ventanas-seguridad";

/** Pantallas desde las que se abre «Mi perfil»: al volver o guardar se regresa a la misma. */
const ORIGENES = { panel: "/professionals", configuracion: "/settings" } as const;
type Origen = keyof typeof ORIGENES;

export const Route = createFileRoute("/mi-perfil")({
  validateSearch: (search: Record<string, unknown>): { desde?: Origen } =>
    search.desde === "panel" || search.desde === "configuracion" ? { desde: search.desde } : {},
  head: () => ({ meta: [{ title: "Mi perfil · Clippr" }, { name: "robots", content: "noindex" }] }),
  component: MiPerfilPage,
});

// «Mi perfil»: lo tiene toda cuenta, con cualquier rol. Los datos personales (foto, nombre y datos) son de cada
// persona; el perfil profesional (descripción, especialidades, portafolio) es opcional y no significa atender clientes.
function MiPerfilPage() {
  const { loading, session, user, profile, businessId } = useAuth();
  const navigate = useNavigate();
  const apiPersonal = React.useRef<ApiFormulario | null>(null);
  const apiProfesional = React.useRef<ApiFormulario | null>(null);
  const [sucioPersonal, setSucioPersonal] = React.useState(false);
  const [sucioProfesional, setSucioProfesional] = React.useState(false);
  const [guardando, setGuardando] = React.useState(false);
  const [cambiandoClave, setCambiandoClave] = React.useState(false);
  const router = useRouter();
  const puedeVolver = useCanGoBack();
  const { desde } = Route.useSearch();
  // Vuelve a la pantalla desde la que se abrió. En el primer ingreso (o entrando directo) va a su inicio.
  const destino = desde ? ORIGENES[desde] : profile?.role === "profesional" ? "/professionals" : "/dashboard";
  // Quien atiende (profesional, o propietario, socio o encargado con ficha propia) edita también su perfil público.
  // Los demás integrantes del negocio, solo foto y nombre.
  const atiende = profile?.role === "profesional" || Boolean(profile?.employee_id);
  React.useEffect(() => {
    if (!loading && !session) navigate({ to: "/login", replace: true });
  }, [loading, session, navigate]);

  return (
    <div className="cj-hoja cj-texto min-h-dvh">
      <div className="cj-linea sticky top-0 z-20 border-b">
        <div className="cj-hoja mx-auto flex max-w-md items-center gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top,0px)+12px)]">
          <Link
            to={destino}
            aria-label="Volver"
            onClick={(e) => {
              e.preventDefault();
              // Con pantalla de origen, vuelve sin recargar la página.
              if (desde && puedeVolver) router.history.back();
              else if (desde) void navigate({ to: destino, replace: true });
              else window.location.assign(destino);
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
              basico={Boolean(businessId) && !atiende}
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
                  // Recarga a propósito: la foto y el nombre nuevos se tienen que ver en toda la app.
                  window.location.assign(destino);
                }
              }}
              className="pr-guardar mt-4 h-12 w-full rounded-full text-base font-bold disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar perfil"}
            </button>
            {/* La contraseña de la cuenta se cambia acá (antes estaba en Configuración → Seguridad). */}
            <button
              type="button"
              onClick={() => setCambiandoClave(true)}
              className="pr-opcion cj-texto mt-3 flex h-12 w-full items-center gap-3 rounded-full px-4 text-left text-base font-semibold"
            >
              <KeyRound className="cj-violeta size-5 shrink-0" />
              <span className="min-w-0 flex-1">Cambiar contraseña</span>
              <ChevronRight className="cj-suave size-5 shrink-0" />
            </button>
            {cambiandoClave ? <VentanaAcceso email={user.email ?? profile?.email ?? null} onCerrar={() => setCambiandoClave(false)} /> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
