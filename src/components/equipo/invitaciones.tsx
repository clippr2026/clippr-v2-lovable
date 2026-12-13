import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Mail, Clock, ConciergeBell, Copy, Handshake, MessageCircle, ShieldCheck, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { matrizQr } from "@/lib/qr";
import { nombreAcceso, OPCIONES_INVITACION, type OpcionInvitacion, type Puesto } from "@/lib/puestos";
import {
  enlaceInvitacion,
  errorInvitacion,
  ESTADO_INVITACION,
  mostrarCodigo,
  tiempoRestante,
  type EstadoInvitacion,
} from "@/lib/invitaciones";

export type RolInvitable = "socio" | "admin_local" | "profesional";
// Sin rol: se elige entre las opciones. Con rol (perfil ya cargado), el código se genera al abrir.
export type PedidoInvitacion = { rol?: RolInvitable | null; puesto?: Puesto | null; profesionalId?: string | null; nombre?: string | null; sucursal?: string | null };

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
  claimed_avatar?: string | null;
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

const ICONOS = { socio: Handshake, encargado: ShieldCheck, recepcionista: ConciergeBell, profesional: UserRound } as const;

/** Ventana para crear una invitación y compartirla. */
export function InvitarPersona({
  businessId,
  pedido,
  permisosDe,
  yaCreada,
  onClose,
  onCambio,
}: {
  businessId: string;
  pedido: PedidoInvitacion;
  permisosDe: (rol: RolInvitable | "recepcionista") => Record<string, boolean>;
  yaCreada?: Activa | null;
  onClose: () => void;
  onCambio: () => void;
}) {
  type Acceso = { rol: RolInvitable; puesto: Puesto | null };
  const inicial: Acceso | null = pedido.rol
    ? { rol: pedido.rol, puesto: pedido.puesto ?? (pedido.rol === "profesional" ? "profesional" : null) }
    : null;
  const [acceso, setAcceso] = React.useState<Acceso | null>(inicial);
  const [activa, setActiva] = React.useState<Activa | null>(yaCreada ?? null);
  const [ocupado, setOcupado] = React.useState(false);
  const { branches, activeBranchId } = useAuth();
  const sucursales = branches.filter((b) => b.is_active);
  // Sucursal de la invitación: una en particular o «todas» (null). Arranca en la elegida en Inicio. Con una sola
  // sucursal no se pregunta: queda «Todas», así la persona recibe también las sucursales que se abran después
  // (un profesional siempre queda en una; ver p_branch).
  const [sucursal, setSucursal] = React.useState<string | null>(pedido.sucursal ?? (sucursales.length > 1 ? activeBranchId ?? null : null));
  useReloj(!!activa);
  const resta = activa ? tiempoRestante(activa.expires_at) : null;
  const enlace = activa ? enlaceInvitacion(window.location.origin, activa.code) : "";

  async function generar(pedida: Acceso, suc: string | null = sucursal) {
    setAcceso(pedida);
    setOcupado(true);
    if (activa) await rpc("cancel_team_invitation", { p_id: activa.id });
    const { data, error } = await rpc("create_team_invitation", {
      p_business: businessId,
      p_role: pedida.rol,
      p_job_title: pedida.puesto,
      // Un perfil ya cargado usa su sucursal; si no, la elegida acá. Un profesional siempre tiene una.
      p_branch: pedido.profesionalId ? (pedido.sucursal ?? null) : pedida.rol === "profesional" ? (suc ?? activeBranchId ?? null) : suc,
      // Permisos habituales de ese acceso; después se ajustan desde la ficha de la persona.
      p_permissions: permisosDe(pedida.puesto === "recepcionista" ? "recepcionista" : pedida.rol),
      p_professional: pedido.profesionalId ?? null,
    });
    setOcupado(false);
    if (error) return toast.error(errorInvitacion(error.message));
    setActiva(data as Activa);
    onCambio();
  }

  // Invitar a un perfil ya cargado no pregunta nada.
  const pedidoAlAbrir = React.useRef(false);
  React.useEffect(() => {
    if (!inicial || yaCreada || pedidoAlAbrir.current) return;
    pedidoAlAbrir.current = true;
    void generar(inicial);
  }, []);

  const selectorSucursal =
    sucursales.length > 1 && !pedido.profesionalId ? (
      <div className="px-1">
        <p className="cj-suave mb-1.5 text-sm">¿En qué sucursal va a trabajar?</p>
        <div className="flex flex-wrap gap-2">
          {[...sucursales.map((b) => ({ id: b.id as string | null, nombre: b.name.replace(/^sucursal\s+/i, "") })), { id: null, nombre: "Todas" }].map((o) => (
            <button
              key={o.id ?? "todas"}
              type="button"
              disabled={ocupado}
              onClick={() => {
                setSucursal(o.id);
                // Con un código ya generado, se genera uno nuevo para la sucursal elegida (el anterior se cancela).
                if (activa && acceso) void generar(acceso, o.id);
              }}
              aria-pressed={sucursal === o.id}
              className={cn("h-10 rounded-full px-4 text-sm font-semibold transition disabled:opacity-50", sucursal === o.id ? "pr-guardar" : "cj-tarjeta cj-texto")}
            >
              {o.nombre}
            </button>
          ))}
        </div>
        <p className="cj-suave mt-1.5 text-xs">Quien queda en una sucursal solo ve esa. «Todas» le deja elegir. Un profesional siempre trabaja en una sola.</p>
      </div>
    ) : null;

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
    if (!activa) return;
    try {
      await navigator.clipboard.writeText(mostrarCodigo(activa.code));
      toast.success("Código copiado");
    } catch {
      toast.error("No se pudo copiar el código.");
    }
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
            <>
            {selectorSucursal}
            <div className="cj-tarjeta p-4 text-center">
              {resta ? (
                <>
                  <h4 className="cj-texto text-xl font-extrabold">Escaneá para unirte</h4>
                  <p className="cj-suave mb-3 mt-1 text-sm">Escaneá el QR con la cámara de tu celular.</p>
                  <Qr texto={enlace} />
                  {/* Solo quien se suma como profesional ingresa el código a mano; el resto entra con el QR o el enlace. */}
                  {acceso?.rol === "profesional" ? (
                    <>
                      <p className="cj-suave mb-1.5 mt-3 text-sm">Código de invitación</p>
                      <div className="pr-campo flex h-14 items-center gap-2 rounded-2xl pl-4 pr-1.5">
                        <span className="cj-texto min-w-0 flex-1 text-left text-xl font-extrabold tracking-[0.14em]">{mostrarCodigo(activa.code)}</span>
                        <button type="button" onClick={() => void copiar()} aria-label="Copiar código" className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
                          <Copy className="cj-violeta h-5 w-5" />
                        </button>
                      </div>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`Te invito a sumarte al equipo en Clippr. Entrá con este enlace: ${enlace}`)}`, "_blank", "noopener")}
                    className="pr-guardar mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-base font-bold"
                  >
                    <MessageCircle className="h-5 w-5" /> Enviar por WhatsApp
                  </button>
                  <p className="cj-suave mt-3 flex items-center justify-center gap-1.5 text-sm">
                    <Clock className="h-4 w-4" />
                    <span>
                      Vence en <b className="cj-amarillo text-base">{resta}</b> · Un solo uso
                    </span>
                  </p>
                </>
              ) : (
                <p className="cj-texto py-4 text-base font-semibold">La invitación venció.</p>
              )}
              <div className="cj-linea mt-3 flex items-center justify-between gap-3 border-t pt-1">
                <button type="button" disabled={ocupado} onClick={() => acceso && void generar(acceso)} className="cj-violeta h-11 text-sm font-semibold disabled:opacity-40">
                  Generar otro código
                </button>
                {resta ? (
                  <button type="button" disabled={ocupado} onClick={() => void cancelar()} className="cj-rojo h-11 text-sm font-semibold disabled:opacity-40">
                    Cancelar invitación
                  </button>
                ) : null}
              </div>
            </div>
            </>
          ) : inicial ? (
            <div className="cj-tarjeta p-4 text-center">
              {ocupado ? (
                <p className="cj-suave py-6 text-base">Generando invitación…</p>
              ) : (
                <button type="button" onClick={() => void generar(inicial)} className="pr-guardar h-12 w-full rounded-full text-base font-bold">
                  Generar invitación
                </button>
              )}
            </div>
          ) : (
            <>
              {selectorSucursal}
              <p className="cj-suave px-1 text-sm">Elegí el tipo de persona que querés sumar.</p>
              {OPCIONES_INVITACION.map((o: OpcionInvitacion) => {
                const Icono = ICONOS[o.id];
                const generando = ocupado && acceso?.rol === o.rol && acceso.puesto === o.puesto;
                return (
                  <button key={o.id} type="button" disabled={ocupado} onClick={() => void generar({ rol: o.rol, puesto: o.puesto })} className="cj-tarjeta flex w-full items-center gap-3 p-3.5 text-left transition active:scale-[0.99] disabled:opacity-60">
                    <span className="pr-campo grid h-12 w-12 shrink-0 place-items-center rounded-xl">
                      <Icono className="cj-violeta h-6 w-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="cj-texto block text-base font-bold">{o.nombre}</span>
                      <span className="cj-suave block text-sm">{generando ? "Generando invitación…" : o.detalle}</span>
                    </span>
                    <ChevronRight className="cj-suave h-5 w-5 shrink-0" />
                  </button>
                );
              })}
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
  sucursalId = null,
  version,
  onVer,
  onIncorporado,
}: {
  businessId: string;
  /** Sucursal elegida: solo se ven las invitaciones de esa sucursal. */
  sucursalId?: string | null;
  version: number;
  onVer: (fila: { id: string; code: string; expires_at: string; role: RolInvitable; job_title: Puesto | null; professional_id: string | null }) => void;
  onIncorporado: () => void;
}) {
  const [filas, setFilas] = React.useState<Fila[]>([]);
  const [ocupada, setOcupada] = React.useState<string | null>(null);
  const [abierta, setAbierta] = React.useState(false);
  // El historial arranca cerrado y muestra las últimas; así no tapa lo que está en curso.
  const [verHistorial, setVerHistorial] = React.useState(false);
  const [cantidadHistorial, setCantidadHistorial] = React.useState(3);

  const cargar = React.useCallback(async () => {
    const { data, error } = await rpc("team_invitations_list", { p_business: businessId });
    const todas = error ? [] : ((data as Fila[] | null) ?? []);
    setFilas(sucursalId ? todas.filter((f) => f.branch_id === sucursalId) : todas);
  }, [businessId, sucursalId]);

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
    <div className="cj-tarjeta px-3.5">
      <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} className="flex h-12 w-full items-center gap-3 text-left">
        <Mail className="h-5 w-5 shrink-0 cj-violeta" />
        <span className="cj-texto min-w-0 flex-1 truncate text-base font-semibold">{enCurso.length > 0 ? `Invitaciones pendientes (${enCurso.length})` : "Invitaciones"}</span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 cj-suave transition-transform", abierta && "rotate-180")} />
      </button>
      {abierta ? (
        <div className="cj-linea border-t">
      {enCurso.map((f) => {
        const estado = estadoDe(f);
        const detalle = nombreAcceso(f.role, f.job_title);
        return (
          <React.Fragment key={f.id}>
          <div className="cj-linea border-b py-3 last:border-b-0">
            <div className="flex items-start justify-between gap-3">
              {f.claimed_name ? (
                // Quien envió la solicitud: su foto o, si no tiene, la inicial.
                <span className="pr-campo grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full text-lg font-bold">
                  {f.claimed_avatar ? <img src={f.claimed_avatar} alt="" className="h-full w-full object-cover" /> : f.claimed_name.slice(0, 1).toUpperCase()}
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="cj-texto truncate text-base font-semibold">{f.claimed_name ?? detalle}</div>
                <div className="cj-suave truncate text-sm">{f.claimed_name ? `${detalle} · ${f.claimed_email ?? ""}` : null}</div>
                <div className={cn("text-sm font-semibold", estado === "awaiting" ? "cj-amarillo" : estado === "accepted" ? "cj-verde" : "cj-suave")}>
                  {ESTADO_INVITACION[estado]}
                  {estado === "pending" ? ` · ${tiempoRestante(f.expires_at)}` : ""}
                </div>
              </div>
              {estado === "pending" && f.code ? (
                <button type="button" onClick={() => onVer({ id: f.id, code: f.code!, expires_at: f.expires_at, role: f.role as RolInvitable, job_title: f.job_title as Puesto | null, professional_id: f.professional_id })} className="pr-opcion h-10 shrink-0 rounded-full px-4 text-sm font-semibold">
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
          </React.Fragment>
        );
      })}
      {enCurso.length === 0 ? <p className="cj-suave py-3 text-sm">No hay invitaciones en curso.</p> : null}
      {anteriores.length > 0 ? (
        <div className="cj-linea border-t">
          <button type="button" onClick={() => setVerHistorial((v) => !v)} aria-expanded={verHistorial} className="flex h-11 w-full items-center gap-2 text-left">
            <span className="cj-suave min-w-0 flex-1 text-sm font-semibold">Historial ({anteriores.length})</span>
            <ChevronDown className={cn("h-4 w-4 shrink-0 cj-suave transition-transform", verHistorial && "rotate-180")} />
          </button>
          {verHistorial ? (
            <div className="pb-2">
              {anteriores.slice(0, cantidadHistorial).map((f) => {
                const estado = estadoDe(f);
                const detalle = nombreAcceso(f.role, f.job_title);
                return (
                  <div key={f.id} className="flex items-center gap-2 py-1.5 text-sm">
                    <span className="cj-texto min-w-0 flex-1 truncate">{f.claimed_name ? `${f.claimed_name} · ${detalle}` : detalle}</span>
                    <span className={cn("shrink-0 font-semibold", estado === "accepted" ? "cj-verde" : "cj-suave")}>{ESTADO_INVITACION[estado]}</span>
                  </div>
                );
              })}
              {anteriores.length > cantidadHistorial ? (
                <button type="button" onClick={() => setCantidadHistorial((n) => n + 5)} className="cj-violeta h-10 w-full text-sm font-semibold">
                  Ver más
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
        </div>
      ) : null}
    </div>
  );
}
