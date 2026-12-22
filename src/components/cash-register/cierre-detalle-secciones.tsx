import * as React from "react";
import { CreditCard, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

// Piezas del detalle de un cierre: resumen único (efectivo + dinero digital) con el arqueo plegado,
// y las secciones desplegables de la jornada.

const pesos = (v: number) => `${v < 0 ? "-" : ""}$${Math.round(Math.abs(v)).toLocaleString("es-AR")}`;

export type LadoDelCierre = { esperado: number; contado: number | null; diferencia: number | null };

function textoDiferencia(d: number) {
  return `${d > 0 ? "Sobran" : "Faltan"} ${pesos(Math.abs(d))}`;
}

/**
 * Cierre guardado: las mismas tarjetas que «Revisar cierre», en solo lectura.
 * Efectivo y digital muestran lo registrado al cerrar; el total incluye los ajustes posteriores
 * (el mismo importe que el historial) y el original queda indicado debajo.
 */
export function ResumenDelCierre({
  efectivo,
  digital,
  ajustes = 0,
  ajustesDetalle,
}: {
  efectivo: LadoDelCierre;
  digital: LadoDelCierre;
  /** Suma de los ajustes posteriores al cierre (0 si no hay). */
  ajustes?: number;
  /** Ajustes posteriores con su nota: siempre a la vista, debajo del total. */
  ajustesDetalle?: React.ReactNode;
}) {
  const valor = (l: LadoDelCierre) => l.contado ?? l.esperado;
  const original = valor(efectivo) + valor(digital);
  const esperado = efectivo.esperado + digital.esperado;
  const diferencia = original - esperado;
  const etiqueta = (d: number) => (
    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums", Math.abs(d) < 0.5 ? "cierre-dif-ok" : "cierre-dif-mal")}>
      {Math.abs(d) < 0.5 ? "Sin diferencia" : textoDiferencia(d)}
    </span>
  );
  const lados = [
    { titulo: "Efectivo en caja", icono: <Wallet className="cj-amarillo size-4" />, lado: efectivo, contadoLabel: "Contado", clase: "cierre-lado-efectivo" },
    { titulo: "Dinero digital", icono: <CreditCard className="cj-azul size-4" />, lado: digital, contadoLabel: "Saldo real", clase: "cierre-lado-digital" },
  ];
  return (
    <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-2.5 md:space-y-0">
      {lados.map(({ titulo, icono, lado, contadoLabel, clase }) => (
        <section key={titulo} className={cn("cierre-lado space-y-2 px-4 py-3", clase)}>
          <div className="flex items-center justify-between gap-2">
            <div className="cj-texto flex items-center gap-1.5 text-sm font-semibold">
              {icono} {titulo}
            </div>
            {lado.contado == null || lado.diferencia == null ? (
              <span className="cj-suave text-xs font-semibold">Sin arqueo</span>
            ) : (
              etiqueta(lado.diferencia)
            )}
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            {[
              { nombre: "Esperado", monto: lado.esperado as number | null },
              { nombre: contadoLabel, monto: lado.contado },
            ].map((x) => (
              <div key={x.nombre}>
                <div className="cj-suave text-xs">{x.nombre}</div>
                <div className="cj-texto mt-0.5 flex h-10 items-center text-lg font-semibold tabular-nums">
                  {x.monto == null ? "—" : pesos(x.monto)}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <section className="cierre-lado cierre-total px-4 py-3 md:col-span-2">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="cj-suave text-xs">{ajustesDetalle ? "Total actualizado" : "Total del cierre"}</div>
            <div className="cj-texto text-2xl font-bold tabular-nums">{pesos(original + ajustes)}</div>
          </div>
          {Math.abs(diferencia) >= 0.5 && (
            <div className="text-right">
              <div className="cj-suave text-xs">Esperado</div>
              <div className="cj-texto text-lg font-semibold tabular-nums">{pesos(esperado)}</div>
              <div className="mt-1">{etiqueta(diferencia)}</div>
            </div>
          )}
        </div>
        {ajustesDetalle && (
          <div className="cj-suave mt-1 text-xs">
            Cierre original {pesos(original)} · ajustes posteriores {ajustes > 0 ? "+" : ""}
            {pesos(ajustes)}
          </div>
        )}
      </section>
      {ajustesDetalle && <div className="md:col-span-2">{ajustesDetalle}</div>}
    </div>
  );
}

/** Correo → nombre del profesional del equipo, para no mostrar correos donde hay un nombre. */
/** Nombres ya cargados por negocio: al volver a abrir un cierre se ven al instante. */
const nombresCache = new Map<string, Record<string, string>>();

/** null mientras se cargan (para no mostrar el usuario y que después cambie por el nombre). */
// Nombre de quien cobró por su cuenta (payments.charged_by = auth user id):
// profesionales con su nombre de profesional; recepción, encargados y socios
// con su nombre en el equipo. Mismo criterio que useNombresPorCorreo.
const nombresUsuarioCache = new Map<string, Record<string, string>>();
export function useNombresPorUsuario(businessId: string | null): Record<string, string> {
  const [mapa, setMapa] = React.useState<Record<string, string>>(() => (businessId ? (nombresUsuarioCache.get(businessId) ?? {}) : {}));
  React.useEffect(() => {
    if (!businessId) return;
    const enCache = nombresUsuarioCache.get(businessId);
    if (enCache) {
      setMapa(enCache);
      return;
    }
    let cancelado = false;
    void Promise.all([
      supabase.from("team_members").select("auth_user_id,professional_id,full_name").eq("business_id", businessId),
      supabase.from("employees").select("id,full_name").eq("business_id", businessId),
      supabase.auth.getUser().then(async ({ data }) => {
        if (!data.user) return null;
        const { data: perfil } = await supabase.from("profiles").select("employee_id,full_name").eq("id", data.user.id).maybeSingle();
        return { id: data.user.id, perfil: perfil as { employee_id: string | null; full_name: string | null } | null };
      }),
    ]).then(([miembros, empleados, yo]) => {
      if (cancelado) return;
      const nombres = new Map(((empleados.data ?? []) as Array<{ id: string; full_name: string | null }>).map((e) => [e.id, e.full_name]));
      const m: Record<string, string> = {};
      const propio = (yo?.perfil?.employee_id ? nombres.get(yo.perfil.employee_id) : null) ?? yo?.perfil?.full_name;
      if (yo && propio && !propio.includes("@")) m[yo.id] = propio;
      for (const t of (miembros.data ?? []) as Array<{ auth_user_id: string | null; professional_id: string | null; full_name: string | null }>) {
        const delEquipo = t.full_name?.trim() && !t.full_name.includes("@") ? t.full_name.trim() : null;
        const nombre = (t.professional_id ? nombres.get(t.professional_id) : null) ?? delEquipo;
        if (t.auth_user_id && nombre) m[t.auth_user_id] = nombre;
      }
      nombresUsuarioCache.set(businessId, m);
      setMapa(m);
    });
    return () => {
      cancelado = true;
    };
  }, [businessId]);
  return mapa;
}

export function useNombresPorCorreo(businessId: string | null): Record<string, string> | null {
  const [mapa, setMapa] = React.useState<Record<string, string> | null>(() => (businessId ? (nombresCache.get(businessId) ?? null) : {}));
  React.useEffect(() => {
    if (!businessId) {
      setMapa({});
      return;
    }
    if (!nombresCache.has(businessId)) setMapa(null);
    let cancelado = false;
    void Promise.all([
      supabase.from("team_members").select("email,professional_id,full_name").eq("business_id", businessId),
      supabase.from("employees").select("id,full_name").eq("business_id", businessId),
      // La cuenta que está mirando: su correo puede no estar en el equipo y sí tener perfil.
      supabase.auth.getUser().then(async ({ data }) => {
        if (!data.user?.email) return null;
        const { data: perfil } = await supabase.from("profiles").select("employee_id,full_name").eq("id", data.user.id).maybeSingle();
        return { email: data.user.email, perfil: perfil as { employee_id: string | null; full_name: string | null } | null };
      }),
    ]).then(([miembros, empleados, yo]) => {
      if (cancelado) return;
      const nombres = new Map(((empleados.data ?? []) as Array<{ id: string; full_name: string | null }>).map((e) => [e.id, e.full_name]));
      const m: Record<string, string> = {};
      const propio = (yo?.perfil?.employee_id ? nombres.get(yo.perfil.employee_id) : null) ?? yo?.perfil?.full_name;
      if (yo && propio && !propio.includes("@")) m[yo.email.toLowerCase()] = propio;
      // Profesionales: su nombre de profesional. Recepción, encargados y socios sin profesional: su nombre en el equipo.
      for (const t of (miembros.data ?? []) as Array<{ email: string | null; professional_id: string | null; full_name: string | null }>) {
        const delEquipo = t.full_name?.trim() && !t.full_name.includes("@") ? t.full_name.trim() : null;
        const nombre = (t.professional_id ? nombres.get(t.professional_id) : null) ?? delEquipo;
        if (t.email && nombre) m[t.email.toLowerCase()] = nombre;
      }
      nombresCache.set(businessId, m);
      setMapa(m);
    });
    return () => {
      cancelado = true;
    };
  }, [businessId]);
  return mapa;
}
