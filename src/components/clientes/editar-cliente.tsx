import { useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useUpdateClientData } from "@/hooks/use-clients-data";
import { limpiarTelefono, sugerenciaCorreo } from "@/lib/contacto-valido";

const campo = "h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-base text-white outline-none focus:border-violet-400/60";

/** Ventana para corregir nombre, teléfono y correo de una ficha (mismo diseño que Equipo y Reservas). */
export function EditarCliente({
  businessId,
  cliente,
  onCerrar,
}: {
  businessId: string | null;
  cliente: { id: string; name: string; phone?: string | null; email?: string | null };
  onCerrar: () => void;
}) {
  const [nombre, setNombre] = useState(cliente.name ?? "");
  const [telefono, setTelefono] = useState(cliente.phone ?? "");
  const [correo, setCorreo] = useState(cliente.email ?? "");
  const guardar = useUpdateClientData(businessId);
  const sugerida = sugerenciaCorreo(correo);

  const enviar = () =>
    guardar.mutate(
      { clientId: cliente.id, name: nombre, phone: telefono, email: correo },
      {
        onSuccess: () => {
          toast.success("Datos del cliente actualizados");
          onCerrar();
        },
        onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudieron guardar los datos."),
      },
    );

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-sm"
      onClick={() => !guardar.isPending && onCerrar()}
    >
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-[#08070f] text-white shadow-2xl ring-1 ring-violet-400/30" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
          <h3 className="text-lg font-semibold">Editar datos</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          <label className="block space-y-1.5">
            <span className="text-sm text-white/60">Nombre y apellido</span>
            <input value={nombre} maxLength={80} autoComplete="off" onChange={(e) => setNombre(e.target.value)} className={campo} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-white/60">Teléfono</span>
            <input value={telefono} inputMode="tel" autoComplete="off" onChange={(e) => setTelefono(limpiarTelefono(e.target.value))} className={campo} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-white/60">Correo</span>
            <input value={correo} type="email" inputMode="email" autoCapitalize="none" autoComplete="off" onChange={(e) => setCorreo(e.target.value.trim())} className={campo} />
          </label>
          {sugerida ? (
            <button type="button" onClick={() => setCorreo(sugerida)} className="w-full rounded-xl bg-amber-400/10 px-3.5 py-2.5 text-left text-sm text-amber-200 ring-1 ring-amber-300/30">
              ¿Quisiste decir <span className="font-semibold">{sugerida}</span>? Tocá para corregirlo.
            </button>
          ) : null}
          <p className="text-xs text-white/50">El historial, los turnos y la tarjeta de fidelización siguen unidos a esta ficha.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-4">
          <button type="button" disabled={guardar.isPending} onClick={onCerrar} className="h-12 flex-1 rounded-full bg-white/5 px-4 text-base text-white/70 ring-1 ring-white/10 disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="button"
            disabled={guardar.isPending}
            onClick={enviar}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
          >
            {guardar.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {guardar.isPending ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
