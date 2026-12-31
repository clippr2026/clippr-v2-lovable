import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { whatsappHref } from "@/lib/contacto-valido";
import { deEstado, situacion, type EstadoRetorno, type NuevoRetorno } from "@/lib/retorno-lista";
import { fetchAllRows } from "@/lib/supabase-paginate";

/** Los clientes de una categoría del retorno, con su ficha y WhatsApp a mano. */
export function RetornoLista({ estado, titulo, onVolver }: { estado: EstadoRetorno; titulo: string; onVolver: () => void }) {
  const { businessId, activeBranchId, profile, permissions } = useAuth();
  const navigate = useNavigate();
  const inicio = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => inicio.current?.scrollIntoView({ block: "start" }), []);
  const consulta = useQuery({
    queryKey: ["clients-regreso-detalle", businessId, activeBranchId],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () =>
      fetchAllRows<NuevoRetorno>((from, to) =>
        (supabase.rpc as any)("clippr_clientes_regreso_detalle_v1", { p_business_id: businessId, p_branch_id: activeBranchId ?? null })
          .order("client_id", { ascending: true })
          .range(from, to),
      ),
  });
  const verFicha = !profile?.role || profile.role === "owner" || profile.role === "admin_general" || permissions.clientes === true;
  const clientes = deEstado(consulta.data ?? [], estado);
  return (
    <div ref={inicio} className="space-y-2.5">
      <button type="button" onClick={onVolver} className="cj-violeta flex min-h-11 touch-manipulation items-center gap-1 text-sm font-semibold">
        <ChevronLeft className="size-5" /> Volver
      </button>
      <h3 className="cj-texto text-lg font-bold">
        {titulo}
        {consulta.data && <span className="cj-suave font-semibold"> · {clientes.length.toLocaleString("es-AR")}</span>}
      </h3>
      {consulta.isLoading ? (
        <p className="cj-suave py-8 text-center text-sm">Cargando clientes…</p>
      ) : consulta.isError ? (
        <p className="cj-tarjeta cj-rojo p-3.5 text-sm">No se pudo cargar el listado. Probá de nuevo en un momento.</p>
      ) : clientes.length === 0 ? (
        <p className="cj-tarjeta cj-suave p-3.5 text-sm">No hay clientes en esta categoría.</p>
      ) : (
        <div className="cj-tarjeta divide-y divide-violet-500/15 px-3.5">
          {clientes.map((c) => {
            const wa = whatsappHref(c.telefono);
            const datos = (
              <span className="min-w-0 flex-1">
                <span className="cj-texto block truncate text-[15px] font-semibold">{c.nombre?.trim() || "Sin nombre"}</span>
                {situacion(c).map((t) => (
                  <span key={t} className="cj-suave block text-[13px] leading-snug">{t}</span>
                ))}
              </span>
            );
            return (
              <div key={c.client_id} className="flex items-center gap-2 py-1">
                {verFicha ? (
                  <button
                    type="button"
                    onClick={() => void navigate({ to: "/clients", search: { clientId: c.client_id } as never })}
                    className="flex min-h-12 min-w-0 flex-1 touch-manipulation items-center gap-2 py-1.5 text-left"
                  >
                    {datos}
                    <ChevronRight className="cj-suave size-4 shrink-0" />
                  </button>
                ) : (
                  <div className="flex min-h-12 min-w-0 flex-1 items-center py-1.5">{datos}</div>
                )}
                {wa && (
                  <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${c.nombre ?? "cliente"}`} className="cj-verde grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-emerald-500/10">
                    <WhatsAppIcon className="size-5" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
