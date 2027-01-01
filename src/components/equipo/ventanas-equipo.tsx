import * as React from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CalendarClock, CalendarX2, History, Loader2, Lock, Wallet, type LucideIcon } from "lucide-react";
import type { TurnoFuturo } from "@/lib/turnos-pendientes";

const fecha = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric" }).replace(",", "").replace("-", "/");
  return `${dia} · ${d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
};

function Ventana({ titulo, children, onClose }: { titulo: string; children: React.ReactNode; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="cj-hoja pr-editor max-h-[calc(100dvh-48px)] w-full max-w-md overflow-y-auto rounded-3xl p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="cj-texto text-xl font-bold">{titulo}</h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function ListaTurnos({ turnos }: { turnos: TurnoFuturo[] }) {
  return (
    <ul className="cj-tarjeta mt-3 px-3.5 py-1">
      {turnos.slice(0, 4).map((t) => (
        <li key={t.id} className="cj-linea flex items-center gap-3 border-t py-2 text-sm first:border-t-0">
          <span className="cj-texto shrink-0 font-semibold tabular-nums">{fecha(t.starts_at)}</span>
          <span className="cj-suave min-w-0 flex-1 truncate text-right">{t.client_name?.trim() || "Sin nombre"}</span>
        </li>
      ))}
      {turnos.length > 4 ? <li className="cj-suave py-2 text-sm">y {turnos.length - 4} más</li> : null}
    </ul>
  );
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Antes de guardar un horario que deja turnos ya reservados afuera. Nunca los cancela. */
export function AvisoHorario({ turnos, guardando, onGuardar, onVolver }: { turnos: TurnoFuturo[]; guardando: boolean; onGuardar: () => void; onVolver: () => void }) {
  return (
    <Ventana titulo="Hay turnos reservados" onClose={onVolver}>
      <p className="cj-suave mt-1 text-base">
        {plural(turnos.length, "turno queda", "turnos quedan")} fuera del nuevo horario. No se cancelan: siguen en la Agenda hasta que los reprogrames o los canceles.
      </p>
      <ListaTurnos turnos={turnos} />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" disabled={guardando} onClick={onVolver} className="pr-opcion h-12 rounded-full text-base font-semibold disabled:opacity-50">Volver</button>
        <button type="button" disabled={guardando} onClick={onGuardar} className="pr-guardar h-12 rounded-full text-base font-bold disabled:opacity-50">Guardar igual</button>
      </div>
    </Ventana>
  );
}

/** Quien ya trabaja en el negocio con otro rol empieza también a realizar servicios: misma cuenta, con su perfil profesional. */
export function OfrecerPerfil({ nombre, onCompletar, onClose }: { nombre: string; onCompletar: () => void; onClose: () => void }) {
  return (
    <Ventana titulo="También realiza servicios" onClose={onClose}>
      <p className="cj-suave mt-1 text-base">
        Para que los clientes reserven con <b className="cj-texto">{nombre}</b>, completá su perfil profesional y sus horarios. Sigue usando la misma cuenta y conserva su rol y sus permisos.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <button type="button" onClick={onClose} className="pr-opcion h-12 rounded-full text-base font-semibold">Ahora no</button>
        <button type="button" onClick={onCompletar} className="pr-guardar h-12 rounded-full text-base font-bold">Completar perfil</button>
      </div>
    </Ventana>
  );
}

/** Desvincular del equipo: explica qué pasa y no avanza mientras queden turnos futuros sin resolver. */
export function VentanaDesvincular({
  nombre,
  buscarTurnos,
  ocupado,
  onConfirmar,
  onAgenda,
  onClose,
}: {
  nombre: string;
  /** Turnos futuros de la persona (vacío si no atiende clientes). */
  buscarTurnos: () => Promise<TurnoFuturo[]>;
  ocupado: boolean;
  onConfirmar: () => void;
  onAgenda: () => void;
  onClose: () => void;
}) {
  const [turnos, setTurnos] = React.useState<TurnoFuturo[] | null>(null);
  const [fallo, setFallo] = React.useState(false);
  const buscar = React.useRef(buscarTurnos);
  buscar.current = buscarTurnos;
  const revisar = React.useCallback(async () => {
    setFallo(false);
    try {
      setTurnos(await buscar.current());
    } catch {
      setFallo(true);
    }
  }, []);
  React.useEffect(() => void revisar(), [revisar]);
  const pendientes = turnos?.length ?? 0;
  const efectos: [LucideIcon, string, string][] = [
    [Lock, "cj-rojo", "Perderá el acceso al negocio."],
    [CalendarX2, "cj-rojo", "Dejará de recibir reservas."],
    [History, "cj-verde", "Se conservará su historial de atenciones y ventas."],
    [Wallet, "cj-verde", "Las comisiones pendientes no se eliminarán."],
    [CalendarClock, "cj-amarillo", "Los turnos futuros deberán resolverse antes de desvincularlo."],
  ];
  return (
    <Ventana titulo="Desvincular del equipo" onClose={() => !ocupado && onClose()}>
      <p className="cj-suave mt-1 text-base">
        Vas a desvincular a <b className="cj-texto">{nombre}</b>.
      </p>
      <ul className="mt-3 space-y-2.5">
        {efectos.map(([Icono, color, texto]) => (
          <li key={texto} className="cj-texto flex items-start gap-3 text-base leading-snug">
            <Icono className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} /> {texto}
          </li>
        ))}
      </ul>
      {pendientes > 0 ? (
        <>
          <p className="cj-amarillo mt-4 flex items-start gap-2 text-base font-semibold">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            Tiene {plural(pendientes, "turno futuro", "turnos futuros")}. Reprogramá, reasigná o cancelá {pendientes === 1 ? "ese turno" : "esos turnos"} para poder desvincularlo.
          </p>
          <ListaTurnos turnos={turnos!} />
        </>
      ) : null}
      {fallo ? (
        <p className="cj-amarillo mt-4 text-base font-semibold">
          No se pudieron revisar sus turnos futuros.{" "}
          <button type="button" onClick={() => void revisar()} className="cj-violeta underline">Reintentar</button>
        </p>
      ) : null}
      <div className="mt-5 grid grid-cols-2 gap-2">
        <button type="button" disabled={ocupado} onClick={onClose} className="pr-opcion h-12 rounded-full text-base font-semibold disabled:opacity-50">Cancelar</button>
        {pendientes > 0 ? (
          <button type="button" onClick={onAgenda} className="pr-guardar h-12 rounded-full text-base font-bold">Ir a la Agenda</button>
        ) : (
          <button type="button" disabled={ocupado || turnos === null || fallo} onClick={onConfirmar} className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-red-600 text-base font-bold text-white disabled:opacity-50">
            {ocupado || (turnos === null && !fallo) ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {ocupado ? "Desvinculando…" : "Desvincular"}
          </button>
        )}
      </div>
    </Ventana>
  );
}
