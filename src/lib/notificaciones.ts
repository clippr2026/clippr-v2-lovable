import { supabase } from "@/integrations/supabase/client";
import { idsGastosDeFondos } from "@/lib/expense-origin";
import { miConsulta } from "@/lib/soporte";
import { findAllPendingCierres } from "@/lib/caja-cierre";
import { agruparDeudas } from "@/lib/deudas-clientes";
import { getFichasDeAdministradores, getTodayFichajeSummary } from "@/lib/fichaje";
import type { PermKey } from "@/hooks/use-auth";
import { avisosDeResenas, type ResenaNueva } from "@/lib/aviso-resena";

// Centro de notificaciones. Todo sale de los datos reales del negocio (no hay una tabla de notificaciones):
// · Importantes: SOLO lo que pide atención o una acción (seña por aprobar, caja sin cerrar,
//   saldo pendiente de un cliente, solicitud de un profesional, liquidación sin pagar, profesional que no fichó a horario, stock bajo)
//   y las reseñas nuevas.
//   La campanita cuenta únicamente estos, sin leer.
// · Actividad: lo informativo (turnos reservados, reservas online confirmadas, cancelaciones, señas aprobadas, cobros, fichajes,
//   gastos, cierres, liquidaciones).
// Cada aviso respeta la sucursal activa (cuando el dato la tiene) y los permisos del usuario.
// Leído / no leído se guarda en el dispositivo, por negocio.

export type TipoAviso =
  | "reserva"
  | "cancelacion"
  | "sena"
  | "caja"
  | "bolsa"
  | "liquidacion"
  | "fichaje"
  | "cobro"
  | "gasto"
  | "cierre"
  | "tardanza"
  | "stock"
  | "adelanto"
  | "reprogramacion"
  | "horario"
  | "desvinculacion"
  | "rol"
  | "resena"
  | "deuda"
  | "soporte"
  | "clima";

export type Aviso = {
  id: string;
  tipo: TipoAviso;
  titulo: string;
  detalle: string;
  fecha: string; // ISO
  to: string;
  search?: Record<string, string>;
  /** Se destaca en la lista de un profesional (que no tiene pestañas). */
  importante?: boolean;
  /** Aviso de saldo pendiente: se cobra desde el propio centro. */
  deuda?: { ids: string[] };
};

type Contexto = {
  businessId: string;
  branchId: string | null;
  puede: (p: PermKey) => boolean;
  esDueno: boolean;
  /** Profesional: solo ve lo suyo (id de su perfil; "" si todavía no tiene uno). */
  soloDe?: string | null;
};

// Un id que no existe: un profesional sin perfil vinculado no ve nada de otras personas.
const NADIE = "00000000-0000-0000-0000-000000000000";

const DIAS_ACTIVIDAD = 7;
const LIMITE = 40;
const ONLINE = new Set(["cliente", "client", "online", "public"]);
const esOnline = (rol: unknown) => !rol || ONLINE.has(String(rol).toLowerCase());
const pesos = (n: number) => `$${Math.round(Number(n) || 0).toLocaleString("es-AR")}`;
const desde = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const fechaCorta = (yyyyMmDd: string) =>
  new Date(`${yyyyMmDd}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
const diaClave = (iso: string) => iso.slice(0, 10);

// Cada fuente falla por separado: si una no se puede leer, las demás se muestran igual.
async function seguro<T>(f: () => Promise<T[]>): Promise<T[]> {
  try {
    return await f();
  } catch {
    return [];
  }
}

function porSucursal<Q extends { or: (f: string) => Q }>(q: Q, branchId: string | null): Q {
  return branchId ? q.or(`branch_id.eq.${branchId},branch_id.is.null`) : q;
}

/** Profesionales de la sucursal activa (null = sin filtro, se ven todos). */
async function profesionalesDeSucursal(businessId: string, branchId: string | null): Promise<Set<string> | null> {
  if (!branchId) return null;
  const { data, error } = await supabase.from("employees").select("id").eq("business_id", businessId).eq("branch_id", branchId);
  if (error) return null;
  return new Set(((data ?? []) as { id: string }[]).map((e) => e.id));
}

export async function cargarImportantes(ctx: Contexto): Promise<Aviso[]> {
  const { businessId, branchId, puede, esDueno, soloDe } = ctx;
  const delaSucursal = soloDe != null ? null : await profesionalesDeSucursal(businessId, branchId);
  const esDeSucursal = (id: string | null | undefined) => !delaSucursal || !id || delaSucursal.has(id);
  const tareas: Array<Promise<Aviso[]>> = [];

  // Un profesional tiene una sola lista con todo lo suyo, de lo más nuevo a lo más viejo.
  if (soloDe != null) tareas.push(cargarActividad(ctx));

  // Soporte respondió una consulta hecha desde Clippi: lo ve quien la hizo (dueño). Al tocarlo se abre el chat.
  if (soloDe == null && esDueno) {
    tareas.push(
      seguro(async () => {
        const c = await miConsulta();
        if (!c || c.sin_leer <= 0) return [];
        const ultima = c.respuestas[c.respuestas.length - 1];
        return [
          {
            id: `soporte-${c.id}-${ultima?.id ?? c.sin_leer}`,
            tipo: "soporte" as const,
            titulo: "Soporte respondió tu consulta",
            detalle: ultima?.texto ? (ultima.texto.length > 120 ? `${ultima.texto.slice(0, 117)}…` : ultima.texto) : "Tocá para ver la respuesta en el chat de Clippi.",
            fecha: new Date().toISOString(),
            to: "/settings",
            search: { section: "clippi" },
            importante: true,
          },
        ];
      }),
    );
  }

  // El negocio le cambió el rol: lo ve la propia persona.
  tareas.push(
    seguro(async () => {
      const { data: sesion } = await supabase.auth.getSession();
      const uid = sesion.session?.user?.id;
      if (!uid) return [];
      const { data, error } = await (supabase.from("team_member_audit" as any) as any)
        .select("id,target_role,actor_name,created_at")
        .eq("business_id", businessId)
        .eq("action", "cambio_rol")
        .eq("target_auth_user_id", uid)
        .gte("created_at", desde(30))
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      const NOMBRE: Record<string, string> = {
        socio: "Socio",
        admin_local: "Encargado",
        "admin_local:encargado": "Encargado",
        "admin_local:recepcionista": "Recepcionista",
        recepcionista: "Recepcionista",
        profesional: "Profesional",
      };
      return ((data ?? []) as any[]).map((a) => ({
        id: `rol-${a.id}`,
        tipo: "rol" as const,
        titulo: "Cambió tu rol en el negocio",
        detalle: `Ahora sos ${NOMBRE[String(a.target_role)] ?? "parte del equipo"}${a.actor_name ? ` (lo cambió ${a.actor_name})` : ""}. Tus permisos se actualizaron.`,
        fecha: a.created_at,
        to: "/",
        importante: true,
      }));
    }),
  );

  // Alguien del equipo se desvinculó: lo ve quien administra.
  if (soloDe == null && (esDueno || puede("equipo"))) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("clippr_avisos" as any) as any)
          .select("id,datos,created_at,professional_id")
          .eq("business_id", businessId)
          .eq("tipo", "desvinculacion")
          .gte("created_at", desde(30))
          .order("created_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[]).filter((a) => esDeSucursal(a.professional_id)).map((a) => {
          const turnos = Number(a.datos?.turnos_futuros) || 0;
          return {
            id: `aviso-${a.id}`,
            tipo: "desvinculacion" as const,
            titulo: "Desvinculación del equipo",
            detalle: `${a.datos?.nombre || "Una persona"} se desvinculó del negocio.${turnos ? ` Quedan ${turnos} turno${turnos === 1 ? "" : "s"} futuro${turnos === 1 ? "" : "s"} por resolver.` : ""}`,
            fecha: a.created_at,
            to: turnos ? "/agenda" : "/settings",
            search: turnos ? undefined : { section: "equipo" },
          };
        });
      }),
    );
  }

  // Reseñas nuevas: las del negocio (quien lo administra) y las propias (quien las recibió).
  tareas.push(
    (async () => {
      const inicio = desde(DIAS_ACTIVIDAD);
      const [negocio, propias] = await Promise.all([
        esDueno || puede("configuracion")
          ? seguro<ResenaNueva>(async () => {
              const { data, error } = await (supabase.from("reviews" as any) as any)
                .select("id,client_name,rating,comment,created_at,branch_id")
                .eq("business_id", businessId)
                .in("status", ["published", "pending"])
                .eq("source", "page")
                .gte("created_at", inicio)
                .order("created_at", { ascending: false })
                .limit(LIMITE);
              if (error) throw error;
              return ((data ?? []) as (ResenaNueva & { branch_id?: string | null })[]).filter((r) => !branchId || !r.branch_id || r.branch_id === branchId);
            })
          : Promise.resolve([] as ResenaNueva[]),
        seguro<ResenaNueva>(async () => {
          const { data, error } = await (supabase as any).rpc("my_reviews_detail").gte("created_at", inicio).eq("status", "published").limit(LIMITE);
          if (error) throw error;
          return ((data ?? []) as (ResenaNueva & { branch_id?: string | null })[]).filter((r) => !branchId || !r.branch_id || r.branch_id === branchId);
        }),
      ]);
      const avisos = avisosDeResenas(negocio, propias, Boolean(esDueno || puede("configuracion")));
      if (soloDe == null) return avisos;
      return avisos.map((a) => ({ ...a, titulo: "Nueva reseña", detalle: a.titulo.endsWith(".") ? a.titulo : `${a.titulo}.` }));
    })(),
  );

  // Mañana llueve al menos la mitad del horario de atención de la sucursal. Lo
  // genera la base sola a las 19 h, una vez por sucursal y jornada.
  if (soloDe == null && (esDueno || puede("agenda"))) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.rpc as any)("clima_alertas_v1", { p_business: businessId, p_branch: branchId });
        if (error) throw error;
        return ((data ?? []) as any[]).map((a) => ({
          id: `clima-${a.id}`,
          tipo: "clima" as const,
          titulo: a.manana ? "Se esperan lluvias mañana" : "Se esperan lluvias hoy",
          detalle: a.sucursal ? `${a.sucursal}. ${a.texto}` : a.texto,
          fecha: a.creado,
          to: "/agenda",
          search: { date: a.fecha },
        }));
      }),
    );
  }

  if (puede("senas") || puede("caja")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("appointment_deposits" as any) as any)
          .select("id,amount,proof_uploaded_at,created_at,appointments:appointment_id(client_name,branch_id)")
          .eq("business_id", businessId)
          .eq("status", "review");
        if (error) throw error;
        return ((data ?? []) as any[])
          .filter((d) => !branchId || !d.appointments?.branch_id || d.appointments.branch_id === branchId)
          .map((d) => ({
            id: `sena-${d.id}`,
            tipo: "sena" as const,
            titulo: "Seña por aprobar",
            detalle: `${d.appointments?.client_name || "Un cliente"} envió el comprobante de una seña de ${pesos(d.amount)}.`,
            fecha: d.proof_uploaded_at || d.created_at,
            to: "/cash-register",
            search: { tab: "resumen" },
          }));
      }),
    );
  }

  if (puede("caja")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal(
          supabase
            .from("payments")
            .select("id,client_id,client_name,total,amount,collected_amount,created_at,branch_id")
            .eq("business_id", businessId)
            .in("status", ["pendiente", "parcial"])
            .is("debt_cancelled_at", null)
            .order("created_at", { ascending: false })
            .limit(300) as any,
          branchId,
        );
        if (error) throw error;
        return agruparDeudas((data ?? []) as any[]).map((d) => ({
          id: `deuda-${d.clave}-${Math.round(d.total)}`,
          tipo: "deuda" as const,
          titulo: "Saldo pendiente",
          detalle: `${d.nombre} debe ${pesos(d.total)}.`,
          fecha: d.fecha,
          to: "/cash-register",
          deuda: { ids: d.ids },
        }));
      }),
    );
    tareas.push(
      seguro(async () => {
        const pendientes = await findAllPendingCierres(businessId, branchId);
        return pendientes.map((p) => ({
          id: `caja-${branchId ?? "todas"}-${p.date}`,
          tipo: "caja" as const,
          titulo: "Caja pendiente de cierre",
          detalle: `La caja del ${fechaCorta(p.date)} todavía no se cerró.`,
          fecha: `${p.date}T23:59:00-03:00`,
          to: "/cash-register",
          search: { tab: "cierres" },
        }));
      }),
    );
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("settlement_runs" as any) as any)
          .select("id,professional_id,professional_name,total_to_settle,status,prepared_at")
          .eq("business_id", businessId)
          .gte("prepared_at", desde(45))
          .order("prepared_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[])
          .filter((r) => !["pagada", "anulada", "cancelada"].includes(String(r.status)) && esDeSucursal(r.professional_id))
          .map((r) => ({
            id: `liq-${r.id}`,
            tipo: "liquidacion" as const,
            titulo: "Liquidación pendiente",
            detalle: `Falta pagar la liquidación de ${r.professional_name || "un profesional"} (${pesos(r.total_to_settle)}).`,
            fecha: r.prepared_at,
            to: "/cash-register",
            search: { tab: "profesionales" },
          }));
      }),
    );
  }

  if (esDueno || puede("equipo")) {
    tareas.push(
      seguro(async () => {
        const [a, b] = await Promise.all([
          (supabase as any).rpc("business_join_requests", { p_business: businessId }),
          (supabase as any).rpc("business_rental_requests", { p_business: businessId }),
        ]);
        const unirse = ((a.data ?? []) as any[])
          .filter((r) => r.status === "pending" && (r.initiated_by ?? "professional") === "professional")
          .map((r) => ({
            id: `bolsa-${r.id}`,
            tipo: "bolsa" as const,
            titulo: "Solicitud de la bolsa de trabajo",
            detalle: `${r.full_name || "Un profesional"} quiere sumarse a tu equipo.`,
            fecha: r.created_at || new Date().toISOString(),
            to: "/settings",
            search: { section: "bolsa" },
          }));
        const alquiler = ((b.data ?? []) as any[])
          .filter((r) => r.status === "pending")
          .map((r) => ({
            id: `bolsa-alquiler-${r.id}`,
            tipo: "bolsa" as const,
            titulo: "Solicitud de la bolsa de trabajo",
            detalle: `${r.full_name || "Un profesional"} se postuló${r.posting_title ? ` a «${r.posting_title}»` : ""}.`,
            fecha: r.created_at || new Date().toISOString(),
            to: "/settings",
            search: { section: "bolsa" },
          }));
        return [...unirse, ...alquiler];
      }),
    );
  }

  if ((esDueno || puede("profesionales")) && soloDe == null && branchId) {
    tareas.push(
      seguro(async () => {
        const resumen = await getTodayFichajeSummary(businessId, branchId);
        const ahora = new Date();
        const hoy = ahora.toLocaleDateString("en-CA");
        return resumen.pendientesDetalle
          .filter((p) => {
            if (!p.inicio) return false;
            const [h, m] = p.inicio.split(":").map(Number);
            const entrada = new Date(ahora);
            entrada.setHours(h, m, 0, 0);
            return ahora.getTime() > entrada.getTime() + 5 * 60_000; // 5 min de margen
          })
          .map((p) => {
            const [h, m] = p.inicio!.split(":").map(Number);
            const entrada = new Date(ahora);
            entrada.setHours(h, m, 0, 0);
            return {
              id: `tarde-${p.id}-${hoy}`,
              tipo: "tardanza" as const,
              titulo: "No registró su ingreso",
              detalle: `${p.name} entraba a las ${p.inicio} y todavía no fichó.`,
              fecha: entrada.toISOString(),
              to: "/dashboard",
            };
          });
      }),
    );
  }

  if (esDueno || puede("caja") || puede("catalogo")) {
    tareas.push(
      seguro(async () => {
        let q = (supabase.from("price_catalog") as any)
          .select("id,name,stock,stock_min,active")
          .eq("business_id", businessId)
          .is("deleted_at", null)
          .not("stock", "is", null);
        if (branchId) q = q.eq("branch_id", branchId);
        const { data, error } = await q;
        if (error) throw error;
        const hoy = new Date().toLocaleDateString("en-CA");
        return ((data ?? []) as any[])
          .filter((p) => p.active !== false && Number(p.stock_min) > 0 && Number(p.stock) <= Number(p.stock_min))
          .map((p) => ({
            id: `stock-${p.id}-${Number(p.stock)}`,
            tipo: "stock" as const,
            titulo: "Stock insuficiente",
            detalle: `Quedan ${Number(p.stock)} de «${p.name}» (mínimo ${Number(p.stock_min)}).`,
            fecha: `${hoy}T08:00:00-03:00`,
            to: "/cash-register",
            search: { tab: "inventario" },
          }));
      }),
    );
  }

  return ordenar((await Promise.all(tareas)).flat());
}

export async function cargarActividad(ctx: Contexto): Promise<Aviso[]> {
  const { businessId, branchId, puede, esDueno, soloDe } = ctx;
  const delaSucursal = soloDe != null ? null : await profesionalesDeSucursal(businessId, branchId);
  const esDeSucursal = (id: string | null | undefined) => !delaSucursal || !id || delaSucursal.has(id);
  const tareas: Array<Promise<Aviso[]>> = [];
  const inicio = desde(DIAS_ACTIVIDAD);
  const propio = soloDe != null;
  const suyo = soloDe || NADIE;
  const deQuien = <Q,>(q: Q, columna: string): Q => (propio ? (q as { eq: (c: string, v: string) => Q }).eq(columna, suyo) : q);

  if (propio || puede("agenda")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal<any>(
          deQuien<any>(supabase
            .from("appointments")
            .select("id,client_name,service_name,starts_at,created_at,created_by_role,status,deposit_status,branch_id,employee_id")
            .eq("business_id", businessId)
            .gte("created_at", inicio)
            .order("created_at", { ascending: false })
            .limit(LIMITE), "employee_id"),
          branchId,
        );
        if (error) throw error;
        const { data: profs } = propio ? { data: [] as { id: string; full_name: string | null }[] } : await supabase.from("employees").select("id,full_name").eq("business_id", businessId);
        const nombreProf = new Map(((profs ?? []) as { id: string; full_name: string | null }[]).map((e) => [e.id, e.full_name ?? ""]));
        // Turnos «Reservado» (estado pending, sin seña pendiente: esos van por el aviso de seña) y
        // reservas online ya confirmadas.
        return ((data ?? []) as any[])
          .filter((a) =>
            a.status === "pending"
              ? a.deposit_status !== "pending"
              : esOnline(a.created_by_role) && a.status !== "cancelled",
          )
          .map((a) => {
          return {
            id: `act-reserva-${a.id}`,
            tipo: "reserva" as const,
            titulo: propio ? "Nuevo turno reservado" : a.status === "pending" ? "Reservado" : "Nueva reserva online",
            detalle: `${a.client_name || "Cliente"}${a.service_name ? ` · ${a.service_name}` : ""} · ${new Date(a.starts_at).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${!propio && nombreProf.get(a.employee_id) ? ` · con ${nombreProf.get(a.employee_id)}` : ""}`,
            fecha: a.created_at,
            to: propio ? "/professionals" : "/agenda",
            search: propio ? undefined : { date: diaClave(a.starts_at), turno: a.id },
          };
        });
      }),
    );
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal<any>(
          deQuien<any>(supabase
            .from("appointments")
            .select("id,client_name,service_name,starts_at,cancelled_at,branch_id")
            .eq("business_id", businessId)
            .eq("status", "cancelled")
            .gte("cancelled_at", inicio)
            .order("cancelled_at", { ascending: false })
            .limit(LIMITE), "employee_id"),
          branchId,
        );
        if (error) throw error;
        return ((data ?? []) as any[]).map((a) => ({
          id: `act-cancel-${a.id}`,
          tipo: "cancelacion" as const,
          titulo: "Turno cancelado",
          importante: propio,
          detalle: `${a.client_name || "Cliente"}${a.service_name ? ` · ${a.service_name}` : ""}`,
          fecha: a.cancelled_at,
          to: propio ? "/professionals" : "/agenda",
          search: propio ? undefined : { date: diaClave(a.starts_at) },
        }));
      }),
    );
  }

  if (!propio && (esDueno || puede("profesionales"))) {
    tareas.push(
      seguro(async () => {
        const [{ data, error }, { data: emps }, sinFichaje] = await Promise.all([
          porSucursal(
            (supabase.from("work_sessions" as any) as any)
              .select("id,employee_id,clock_in_at,clock_out_at,branch_id")
              .eq("business_id", businessId)
              .gte("clock_in_at", inicio)
              .order("clock_in_at", { ascending: false })
              .limit(LIMITE),
            branchId,
          ),
          supabase.from("employees").select("id,full_name").eq("business_id", businessId),
          getFichasDeAdministradores(businessId),
        ]);
        if (error) throw error;
        const nombre = new Map(((emps ?? []) as any[]).map((e) => [e.id, e.full_name as string]));
        const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
        return ((data ?? []) as any[]).filter((w) => !sinFichaje.has(w.employee_id)).flatMap((w) => {
          const quien = nombre.get(w.employee_id) || "Un profesional";
          const filas: Aviso[] = [
            { id: `act-ficha-in-${w.id}`, tipo: "fichaje", titulo: "Fichaje de entrada", detalle: `${quien} fichó a las ${hora(w.clock_in_at)}.`, fecha: w.clock_in_at, to: "/dashboard" },
          ];
          if (w.clock_out_at)
            filas.push({ id: `act-ficha-out-${w.id}`, tipo: "fichaje", titulo: "Fichaje de salida", detalle: `${quien} se fue a las ${hora(w.clock_out_at)}.`, fecha: w.clock_out_at, to: "/dashboard" });
          return filas;
        });
      }),
    );
  }

  if (puede("caja")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal(
          supabase
            .from("payments")
            .select("id,client_name,service_name,total,amount,status,created_at,branch_id")
            .eq("business_id", businessId)
            .gte("created_at", inicio)
            .order("created_at", { ascending: false })
            .limit(LIMITE) as any,
          branchId,
        );
        if (error) throw error;
        return ((data ?? []) as any[])
          .filter((p) => !["anulado", "reembolsado", "pendiente"].includes(String(p.status)))
          .map((p) => ({
            id: `act-cobro-${p.id}`,
            tipo: "cobro" as const,
            titulo: "Servicio cobrado",
            detalle: `${p.service_name || "Venta"}${p.client_name ? ` · ${p.client_name}` : ""} · ${pesos(p.total ?? p.amount)}`,
            fecha: p.created_at,
            to: "/cash-register",
            search: { tab: "resumen" },
          }));
      }),
    );
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal(
          supabase
            .from("expenses")
            .select("id,name,amount,created_at,branch_id")
            .eq("business_id", businessId)
            .gte("created_at", inicio)
            .order("created_at", { ascending: false })
            .limit(LIMITE) as any,
          branchId,
        );
        if (error) throw error;
        // Los gastos fijos pagados desde Fondos del negocio quedan solo en Finanzas.
        const deFondos = await idsGastosDeFondos(businessId, branchId ?? null, String(inicio).slice(0, 10), "9999-12-31");
        return ((data ?? []) as any[]).filter((g) => !deFondos.has(String(g.id))).map((g) => ({
          id: `act-gasto-${g.id}`,
          tipo: "gasto" as const,
          titulo: "Gasto registrado",
          detalle: `${g.name || "Gasto"} · ${pesos(Math.abs(Number(g.amount) || 0))}`,
          fecha: g.created_at,
          to: "/cash-register",
          search: { tab: "resumen" },
        }));
      }),
    );
    tareas.push(
      seguro(async () => {
        const { data, error } = await porSucursal(
          (supabase.from("caja_cierres" as any) as any)
            .select("id,fecha,estado,updated_at,branch_id")
            .eq("business_id", businessId)
            .eq("estado", "cerrada")
            .gte("updated_at", inicio)
            .order("updated_at", { ascending: false })
            .limit(LIMITE),
          branchId,
        );
        if (error) throw error;
        return ((data ?? []) as any[]).map((c) => ({
          id: `act-cierre-${c.id}`,
          tipo: "cierre" as const,
          titulo: "Cierre de caja",
          detalle: `Se cerró la caja del ${fechaCorta(c.fecha)}.`,
          fecha: c.updated_at,
          to: "/cash-register",
          search: { tab: "cierres" },
        }));
      }),
    );
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("settlement_runs" as any) as any)
          .select("id,professional_id,professional_name,total_to_settle,prepared_at")
          .eq("business_id", businessId)
          .gte("prepared_at", inicio)
          .order("prepared_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[]).filter((r) => esDeSucursal(r.professional_id)).map((r) => ({
          id: `act-liq-${r.id}`,
          tipo: "liquidacion" as const,
          titulo: "Liquidación realizada",
          detalle: `${r.professional_name || "Profesional"} · ${pesos(r.total_to_settle)}`,
          fecha: r.prepared_at,
          to: "/cash-register",
          search: { tab: "profesionales" },
        }));
      }),
    );
  }

  if (puede("senas") || puede("caja")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("appointment_deposits" as any) as any)
          .select("id,paid_amount,amount,approved_at,appointments:appointment_id(client_name,branch_id)")
          .eq("business_id", businessId)
          .gte("approved_at", inicio)
          .order("approved_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[])
          .filter((d) => !branchId || !d.appointments?.branch_id || d.appointments.branch_id === branchId)
          .map((d) => ({
            id: `act-sena-${d.id}`,
            tipo: "sena" as const,
            titulo: "Seña aprobada",
            detalle: `${d.appointments?.client_name || "Cliente"} · ${pesos(d.paid_amount ?? d.amount)}`,
            fecha: d.approved_at,
            to: "/cash-register",
            search: { tab: "resumen" },
          }));
      }),
    );
  }

  // Sus propias liquidaciones.
  if (propio && !puede("caja")) {
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("settlement_runs" as any) as any)
          .select("id,total_to_settle,prepared_at,status")
          .eq("business_id", businessId)
          .eq("professional_id", suyo)
          .gte("prepared_at", inicio)
          .order("prepared_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[])
          .filter((r) => !["anulada", "cancelada"].includes(String(r.status)))
          .map((r) => ({
            id: `act-liq-${r.id}`,
            tipo: "liquidacion" as const,
            titulo: "Liquidación recibida",
            detalle: `El negocio registró tu liquidación de ${pesos(r.total_to_settle)}.`,
            fecha: r.prepared_at,
            to: "/professionals",
          }));
      }),
    );
  }

  if (propio) {
    // Adelantos registrados a su nombre.
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("professional_advances" as any) as any)
          .select("id,amount,created_at")
          .eq("business_id", businessId)
          .eq("professional_id", suyo)
          .gte("created_at", inicio)
          .order("created_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[]).map((a) => ({
          id: `act-adelanto-${a.id}`,
          tipo: "adelanto" as const,
          titulo: "Adelanto registrado",
          detalle: pesos(Math.abs(Number(a.amount) || 0)),
          fecha: a.created_at,
          to: "/professionals",
        }));
      }),
    );
    // Turnos reprogramados y cambios de horario hechos por otra persona.
    tareas.push(
      seguro(async () => {
        const { data, error } = await (supabase.from("clippr_avisos" as any) as any)
          .select("id,tipo,datos,created_at")
          .eq("business_id", businessId)
          .eq("professional_id", suyo)
          .in("tipo", ["reprogramacion", "horario"])
          .gte("created_at", inicio)
          .order("created_at", { ascending: false })
          .limit(LIMITE);
        if (error) throw error;
        return ((data ?? []) as any[]).map((a) => ({
          id: `aviso-${a.id}`,
          tipo: a.tipo as "reprogramacion" | "horario",
          titulo: a.tipo === "horario" ? "Cambio de horario" : "Turno reprogramado",
          detalle:
            a.tipo === "horario"
              ? "El negocio actualizó tu horario."
              : `${a.datos?.cliente || "Cliente"} · ${new Date(a.datos?.nuevo || a.created_at).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`,
          fecha: a.created_at,
          to: "/professionals",
          importante: true,
        }));
      }),
    );
  }

  return ordenar((await Promise.all(tareas)).flat()).slice(0, 150);
}

function ordenar(avisos: Aviso[]): Aviso[] {
  return avisos.filter((a) => a.fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}

// ── Leídas (en el dispositivo, por negocio) ──────────────────────────────────
const claveLeidas = (businessId: string) => `clippr_notificaciones_leidas_${businessId}`;
export const EVENTO_LEIDAS = "clippr:notificaciones-leidas";

export function leerLeidas(businessId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(claveLeidas(businessId)) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function marcarLeidas(businessId: string, ids: string[]) {
  const leidas = leerLeidas(businessId);
  ids.forEach((id) => leidas.add(id));
  try {
    localStorage.setItem(claveLeidas(businessId), JSON.stringify(Array.from(leidas).slice(-800)));
  } catch {
    // Sin almacenamiento: dura hasta recargar.
  }
  window.dispatchEvent(new Event(EVENTO_LEIDAS));
}

/** "Hoy", "Ayer" o la fecha: grupos de la lista. */
export function grupoDeFecha(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) return "Hoy";
  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return "Ayer";
  const texto = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
