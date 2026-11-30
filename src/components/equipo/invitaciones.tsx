import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Copy, Handshake, Share2, ShieldCheck, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { matrizQr } from "@/lib/qr";
import { NOMBRE_ROL, nombrePuesto, PUESTOS, type Puesto } from "@/lib/puestos";
import {
  enlaceInvitacion,
  errorInvitacion,
  ESTADO_INVITACION,
  mostrarCodigo,
  tiempoRestante,
  type EstadoInvitacion,
} from "@/lib/invitaciones";

export type RolInvitable = "socio" | "admin_local" | "profesional";
// Sin rol: primero se elige entre los tres.
export type PedidoInvitacion = { rol?: RolInvitable | null; profesionalId?: string | null; nombre?: string | null; sucursal?: string | null };

type Fila = {
  id: string;
  status: EstadoInvitacion;
  role: string;
  job_title: string | null;
  branch_id: string | null;
  professional_id: string | null;
  code: string | null;
  created_at: string;
  expires_at: string;
  claimed_name: string | null;
  claimed_email: string | null;
};

type Activa = { id: string; code: string; expires_at: string };

const rpc = (nombre: string, args: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a: unknown) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc(nombre, args);

function useReloj(activo: boolean) {
  const [, setT] = React.useState(0);
  React.useEffect(() => {
    if (!activo) return;
    const id = window.setInterval(() => setT((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [activo]);
}

function Qr({ texto }: { texto: string }) {
  const matriz = React.useMemo(() => matrizQr(texto), [texto]);
  const n = matriz.length;
  const trazo = matriz.flatMap((fila, f) => fila.map((oscuro, c) => (oscuro ? `M${c + 4} ${f + 4}h1v1h-1z` : ""))).join("");
  return (
    <svg viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label="Código QR de la invitación" className="mx-auto h-52 w-52 rounded-2xl" shapeRendering="crispEdges">
      <rect width={n + 8} height={n + 8} fill="#fff" />
      <path d={trazo} fill="#000" />
    </svg>
  );
}

const ROLES = [
  { id: "socio", detalle: "Acceso completo, excepto a la suscripción.", Icono: Handshake },
  { id: "admin_local", detalle: "Gestiona el negocio según los permisos asignados.", Icono: ShieldCheck },
  { id: "profesional", detalle: "Gestiona sus turnos, atenciones, comisiones y reseñas.", Icono: UserRound },
] as const;

const chip = (activo: boolean) =>
  cn("cj-chip h-11 !px-4 !text-sm", activo && "ring-1 ring-violet-400/60");

/** Ventana para crear una invitación y compartirla. */
export function InvitarPersona({
  businessId,
  pedido,
  sucursales,
  permisos,
  permisosDe,
  yaCreada,
  onClose,
  onCambio,
}: {
  businessId: string;
  pedido: PedidoInvitacion;
  sucursales: { id: string; name: string }[];
  permisos: { key: string; label: string }[];
  permisosDe: (rol: RolInvitable) => Record<string, boolean>;
  yaCreada?: Activa | null;
  onClose: () => void;
  onCambio: () => void;
}) {
  const [rol, setRol] = React.useState<RolInvitable | null>(pedido.rol ?? null);
  const [puesto, setPuesto] = React.useState<Puesto | null>(pedido.rol === "profesional" ? "profesional" : null);
  const [sucursal, setSucursal] = React.useState<string | null>(pedido.sucursal ?? sucursales[0]?.id ?? null);
  const [elegidos, setElegidos] = React.useState<Record<string, boolean>>(() => (pedido.rol ? permisosDe(pedido.rol) : {}));
  const [activa, setActiva] = React.useState<Activa | null>(yaCreada ?? null);
  const [ocupado, setOcupado] = React.useState(false);
  useReloj(!!activa);
  const resta = activa ? tiempoRestante(activa.expires_at) : null;
  const enlace = activa ? enlaceInvitacion(window.location.origin, activa.code) : "";

  function elegirRol(nuevo: RolInvitable) {
    setRol(nuevo);
    setPuesto(nuevo === "profesional" ? "profesional" : null);
    setElegidos(permisosDe(nuevo));
  }

  async function generar() {
    if (!rol) return;
    setOcupado(true);
    if (activa) await rpc("cancel_team_invitation", { p_id: activa.id });
    const { data, error } = await rpc("create_team_invitation", {
      p_business: businessId,
      p_role: rol,
      p_job_title: puesto,
      p_branch: sucursal,
      p_permissions: elegidos,
      p_professional: pedido.profesionalId ?? null,
    });
    setOcupado(false);
    if (error) return toast.error(errorInvitacion(error.message));
    setActiva(data as Activa);
    onCambio();
  }

  async function cancelar() {
    if (!activa) return;
    setOcupado(true);
    const { error } = await rpc("cancel_team_invitation", { p_id: activa.id });
    setOcupado(false);
    if (error) return toast.error(errorInvitacion(error.message));
    toast.success("Invitación cancelada");
    onCambio();
    onClose();
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(enlace);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar. Compartí el código.");
    }
  }

  async function compartir() {
    const texto = `Sumate a mi equipo en Clippr (vence en 30 minutos): ${enlace}`;
    if (navigator.share) return void navigator.share({ text: texto }).catch(() => {});
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  }

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex items-start justify-center overflow-hidden bg-black/85 p-3 pt-[calc(16px+env(safe-area-inset-top,0px))]">
      <div className="cj-hoja pr-editor flex max-h-[calc(100dvh-32px-env(safe-area-inset-top,0px))] w-full max-w-md flex-col overflow-hidden rounded-3xl shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-3">
          <h3 className="cj-texto min-w-0 flex-1 truncate text-lg font-bold">{pedido.nombre ? `Invitar a ${pedido.nombre}` : "Invitar al equipo"}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="cj-suave -mr-2 grid h-11 w-11 place-items-center rounded-full">
            <X className="h-6 w-6" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
          {activa ? (
            <div className="cj-tarjeta space-y-3 p-4 text-center">
              {resta ? (
                <>
                  <Qr texto={enlace} />
                  <div className="cj-texto text-2xl font-extrabold tracking-[0.18em]">{mostrarCodigo(activa.code)}</div>
                  <p className="cj-suave text-sm">
                    Vence en <b className="cj-amarillo">{resta}</b>. Se usa una sola vez y después tenés que aprobarla.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => void compartir()} className="pr-guardar flex h-12 items-center justify-center gap-2 rounded-full text-base font-bold">
                      <Share2 className="h-4 w-4" /> Compartir
                    </button>
                    <button type="button" onClick={() => void copiar()} className="pr-opcion flex h-12 items-center justify-center gap-2 rounded-full text-base font-semibold">
                      <Copy className="h-4 w-4" /> Copiar enlace
                    </button>
                  </div>
                </>
              ) : (
                <p className="cj-texto py-4 text-base font-semibold">La invitación venció.</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={ocupado} onClick={() => void generar()} className="pr-opcion h-11 rounded-full text-sm font-semibold">Generar otra</button>
                <button type="button" disabled={ocupado || !resta} onClick={() => void cancelar()} className="pr-opcion cj-rojo h-11 rounded-full text-sm font-semibold disabled:opacity-40">Cancelar invitación</button>
              </div>
            </div>
          ) : !rol ? (
            <>
              <p className="cj-suave px-1 text-sm">Elegí el rol de la persona que querés incorporar.</p>
              {ROLES.map(({ id, detalle, Icono }) => (
                <button key={id} type="button" onClick={() => elegirRol(id)} className="cj-tarjeta flex w-full items-center gap-3 p-3.5 text-left transition active:scale-[0.99]">
                  <span className="pr-campo grid h-12 w-12 shrink-0 place-items-center rounded-xl">
                    <Icono className="cj-violeta h-6 w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="cj-texto block text-base font-bold">{NOMBRE_ROL[id]}</span>
                    <span className="cj-suave block text-sm">{detalle}</span>
                  </span>
                  <ChevronRight className="cj-suave h-5 w-5 shrink-0" />
                </button>
              ))}
            </>
          ) : (
            <>
              {!pedido.profesionalId ? (
                <div className="cj-tarjeta flex items-center justify-between gap-3 p-3.5">
                  <div className="min-w-0">
                    <div className="cj-suave text-sm">Rol de acceso</div>
                    <div className="cj-texto text-base font-bold">{NOMBRE_ROL[rol]}</div>
                  </div>
                  <button type="button" onClick={() => setRol(null)} className="pr-opcion h-10 shrink-0 rounded-full px-4 text-sm font-semibold">Cambiar</button>
                </div>
              ) : null}
              <div className="cj-tarjeta p-3.5">
                <div className="cj-texto mb-2 text-base font-bold">Puesto de trabajo</div>
                <div className="flex flex-wrap gap-2">
                  {[{ id: null, nombre: "Sin asignar" }, ...PUESTOS].map((p) => (
                    <button key={p.nombre} type="button" aria-pressed={puesto === p.id} onClick={() => setPuesto(p.id)} className={chip(puesto === p.id)}>{p.nombre}</button>
                  ))}
                </div>
              </div>
              {sucursales.length > 1 ? (
                <div className="cj-tarjeta p-3.5">
                  <div className="cj-texto mb-2 text-base font-bold">Sucursal</div>
                  <div className="flex flex-wrap gap-2">
                    {sucursales.map((s) => (
                      <button key={s.id} type="button" aria-pressed={sucursal === s.id} onClick={() => setSucursal(s.id)} className={chip(sucursal === s.id)}>{s.name}</button>
                    ))}
                  </div>
                </div>
              ) : null}
              {rol === "admin_local" ? (
                <div className="cj-tarjeta p-3.5">
                  <div className="cj-texto mb-2 text-base font-bold">Permisos</div>
                  <div className="flex flex-wrap gap-2">
                    {permisos.map((p) => (
                      <button key={p.key} type="button" aria-pressed={!!elegidos[p.key]} onClick={() => setElegidos((e) => ({ ...e, [p.key]: !e[p.key] }))} className={cn(chip(!!elegidos[p.key]), "flex items-center gap-1.5")}>
                        {elegidos[p.key] ? <Check className="h-4 w-4" /> : null}
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <button type="button" disabled={ocupado} onClick={() => void generar()} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
                {ocupado ? "Generando…" : "Generar invitación"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Invitaciones en curso, con aprobación. No muestra nada si no hay ninguna. */
export function ListaInvitaciones({
  businessId,
  version,
  onVer,
  onIncorporado,
}: {
  businessId: string;
  version: number;
  onVer: (fila: { id: string; code: string; expires_at: string; role: RolInvitable; professional_id: string | null }) => void;
  onIncorporado: () => void;
}) {
  const [filas, setFilas] = React.useState<Fila[]>([]);
  const [ocupada, setOcupada] = React.useState<string | null>(null);
  const [verTodas, setVerTodas] = React.useState(false);

  const cargar = React.useCallback(async () => {
    const { data, error } = await rpc("team_invitations_list", { p_business: businessId });
    setFilas(error ? [] : ((data as Fila[] | null) ?? []));
  }, [businessId]);

  const hayEnCurso = filas.some((f) => f.status === "pending" || f.status === "awaiting");
  React.useEffect(() => {
    void cargar();
  }, [cargar, version]);
  React.useEffect(() => {
    if (!hayEnCurso) return;
    const id = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(id);
  }, [hayEnCurso, cargar]);
  useReloj(hayEnCurso);

  async function decidir(fila: Fila, aprobar: boolean) {
    setOcupada(fila.id);
    const { error } = await rpc("decide_team_invitation", { p_id: fila.id, p_approve: aprobar });
    setOcupada(null);
    if (error) return toast.error(errorInvitacion(error.message));
    toast.success(aprobar ? `${fila.claimed_name ?? "La persona"} ya es parte del equipo` : "Invitación rechazada");
    await cargar();
    if (aprobar) onIncorporado();
  }

  const estadoDe = (f: Fila): EstadoInvitacion => (f.status === "pending" && !tiempoRestante(f.expires_at) ? "expired" : f.status);
  const enCurso = filas.filter((f) => ["pending", "awaiting"].includes(estadoDe(f)));
  const anteriores = filas.filter((f) => !enCurso.includes(f));
  if (filas.length === 0) return null;

  return (
    <div className="cj-tarjeta px-3.5 py-1">
      {[...enCurso, ...(verTodas ? anteriores : [])].map((f) => {
        const estado = estadoDe(f);
        const detalle = [...new Set([NOMBRE_ROL[f.role], nombrePuesto(f.job_title as Puesto | null)])].filter(Boolean).join(" · ");
        return (
          <div key={f.id} className="cj-linea border-b py-3 last:border-b-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="cj-texto truncate text-base font-semibold">{f.claimed_name ?? detalle}</div>
                <div className="cj-suave truncate text-sm">{f.claimed_name ? `${detalle} · ${f.claimed_email ?? ""}` : null}</div>
                <div className={cn("text-sm font-semibold", estado === "awaiting" ? "cj-amarillo" : estado === "accepted" ? "cj-verde" : "cj-suave")}>
                  {ESTADO_INVITACION[estado]}
                  {estado === "pending" ? ` · ${tiempoRestante(f.expires_at)}` : ""}
                </div>
              </div>
              {estado === "pending" && f.code ? (
                <button type="button" onClick={() => onVer({ id: f.id, code: f.code!, expires_at: f.expires_at, role: f.role as RolInvitable, professional_id: f.professional_id })} className="pr-opcion h-10 shrink-0 rounded-full px-4 text-sm font-semibold">
                  Ver QR
                </button>
              ) : null}
            </div>
            {estado === "awaiting" ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={ocupada === f.id} onClick={() => void decidir(f, true)} className="pr-guardar h-11 rounded-full text-sm font-bold disabled:opacity-50">Aprobar</button>
                <button type="button" disabled={ocupada === f.id} onClick={() => void decidir(f, false)} className="pr-opcion cj-rojo h-11 rounded-full text-sm font-semibold disabled:opacity-50">Rechazar</button>
              </div>
            ) : null}
          </div>
        );
      })}
      {anteriores.length > 0 ? (
        <button type="button" onClick={() => setVerTodas((v) => !v)} className="cj-violeta h-11 w-full text-sm font-semibold">
          {verTodas ? "Ocultar anteriores" : `Invitaciones anteriores (${anteriores.length})`}
        </button>
      ) : null}
    </div>
  );
}
