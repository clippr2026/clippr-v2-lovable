import * as React from "react";
import { createPortal } from "react-dom";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { olvidarInvitacion } from "@/lib/invitaciones";
import { rutaSinNegocio } from "@/lib/cuenta-sin-negocio";
import { nombreAcceso } from "@/lib/puestos";
import { useAuth } from "@/hooks/use-auth";
import { useTienePerfilProfesional } from "@/lib/perfil-profesional";

export type MiNegocio = {
  business_id: string;
  business_name: string;
  logo_url: string | null;
  branch_name: string | null;
  role: string;
  job_title: string | null;
  puede_irse: boolean;
  turnos_futuros: number;
};

const rpc = (nombre: string, args?: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a?: unknown) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc(nombre, args);

/** Negocio donde trabaja la cuenta. null mientras carga, si no trabaja en ninguno o si no se pudo leer. */
export function useMiNegocio(userId: string | null) {
  const [negocio, setNegocio] = React.useState<MiNegocio | null>(null);
  React.useEffect(() => {
    let vigente = true;
    setNegocio(null);
    if (!userId) return;
    void rpc("my_membership").then(({ data, error }) => vigente && setNegocio(error ? null : ((data as MiNegocio | null) ?? null)));
    return () => {
      vigente = false;
    };
  }, [userId]);
  return negocio;
}

export function TarjetaNegocio({ negocio }: { negocio: MiNegocio }) {
  const detalle = [negocio.branch_name?.replace(/^sucursal\s+/i, ""), nombreAcceso(negocio.role, negocio.job_title)].filter(Boolean).join(" · ");
  return (
    <div className="cj-tarjeta rounded-xl p-3">
      <div className="cj-suave text-xs">Negocio actual</div>
      <div className="mt-1.5 flex items-center gap-2.5">
        <span className="pr-campo grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg">
          {negocio.logo_url ? <img src={negocio.logo_url} alt="" className="h-full w-full object-cover" /> : <Building2 className="cj-violeta h-5 w-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="cj-texto block truncate text-sm font-bold">{negocio.business_name}</span>
          <span className="cj-suave block text-xs leading-snug">{detalle}</span>
        </span>
        <span className="cj-verde text-xs font-semibold">Activo</span>
      </div>
    </div>
  );
}

export function ConfirmarDesvinculacion({ negocio, onClose }: { negocio: MiNegocio; onClose: () => void }) {
  const [ocupado, setOcupado] = React.useState(false);
  useBodyScrollLock(true);
  const turnos = negocio.turnos_futuros;
  const { user } = useAuth();
  // Solo se menciona el perfil profesional y las reseñas si la persona tiene uno.
  const tienePerfil = useTienePerfilProfesional(user?.id ?? null);

  async function confirmar() {
    setOcupado(true);
    // Si no tiene perfil, la cuenta se va a eliminar: antes se limpia la invitación guardada en ella,
    // para que ninguna pantalla vuelva a mandarla a una invitación mientras se cierra todo.
    olvidarInvitacion();
    if (tienePerfil === false) await supabase.auth.updateUser({ data: { invitacion: null } });
    const { data, error } = await rpc("leave_business", { p_business: negocio.business_id });
    if (error) {
      setOcupado(false);
      return void toast.error("No se pudo completar la desvinculación. Probá de nuevo.");
    }
    // La cuenta queda como profesional independiente y sin invitaciones viejas pendientes.
    olvidarInvitacion();
    const conPerfil = (data as { tiene_perfil?: boolean } | null)?.tiene_perfil === true;
    if (conPerfil) await supabase.auth.updateUser({ data: { account_type: "profesional", invitacion: null } });
    // Sin perfil profesional no queda nada para hacer en la app: se cierra la sesión y se vuelve al ingreso.
    if (!conPerfil) {
      // El ingreso cierra la sesión (y «Recordarme») y avisa; así no se muestra una pantalla rota entre medio.
      return void window.location.assign("/login?desvinculado=1");
    }
    window.location.assign(rutaSinNegocio({ tiene_perfil: conPerfil }));
  }

  return createPortal(
    <div className={`fixed inset-0 z-[10060] grid place-items-center p-4 ${ocupado ? "bg-[#05040b]" : "bg-black/80"}`} onClick={ocupado ? undefined : onClose}>
      <div role="alertdialog" aria-label="Desvincularme del negocio" onClick={(e) => e.stopPropagation()} className="cj-hoja pr-editor w-full max-w-sm rounded-3xl p-5 shadow-2xl">
        <h3 className="cj-texto text-xl font-bold leading-snug">¿Querés desvincularte de {negocio.business_name}?</h3>
        <p className="cj-suave mt-2 text-base">{tienePerfil === false ? "Dejarás de formar parte del equipo y, como no tenés perfil profesional, tu cuenta se eliminará. Esto no se puede deshacer." : "Dejarás de formar parte del equipo, pero conservarás tu cuenta, perfil profesional y reseñas."}</p>
        {turnos > 0 ? (
          <p className="cj-amarillo mt-2 text-sm font-semibold">
            Tenés {turnos} turno{turnos === 1 ? "" : "s"} futuro{turnos === 1 ? "" : "s"}. Se le avisa al negocio para que {turnos === 1 ? "lo resuelva" : "los resuelva"}.
          </p>
        ) : null}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" disabled={ocupado} onClick={onClose} className="pr-opcion h-12 rounded-full text-base font-semibold disabled:opacity-50">Cancelar</button>
          <button type="button" disabled={ocupado} onClick={() => void confirmar()} className="pr-opcion cj-rojo h-12 rounded-full text-base font-bold disabled:opacity-50">
            {ocupado ? "Saliendo…" : "Desvincularme"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
