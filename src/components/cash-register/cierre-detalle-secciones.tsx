import * as React from "react";
import { CheckCircle2, ChevronDown, CreditCard, AlertTriangle, Wallet } from "lucide-react";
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
 * ajustes: ajustes posteriores al cierre por medio (0 si no hay). Arriba se ven los importes actualizados; el cierre
 * guardado no cambia y sus importes originales quedan en «Ver arqueo original».
 */
export function ResumenDelCierre({
  efectivo,
  digital,
  ajustesEfectivo = 0,
  ajustesCuenta = 0,
  ajustesDetalle,
}: {
  efectivo: LadoDelCierre;
  digital: LadoDelCierre;
  ajustesEfectivo?: number;
  ajustesCuenta?: number;
  /** Lista de ajustes posteriores al cierre: se muestra en «Ver ajustes posteriores» (cerrado por defecto). */
  ajustesDetalle?: React.ReactNode;
}) {
  const [verAjustes, setVerAjustes] = React.useState(false);
  const ajustes = ajustesEfectivo + ajustesCuenta;
  const hayAjustes = Math.abs(ajustesEfectivo) >= 0.5 || Math.abs(ajustesCuenta) >= 0.5;
  const [arqueo, setArqueo] = React.useState(false);
  const valor = (l: LadoDelCierre) => l.contado ?? l.esperado;
  const diferencias = [
    { nombre: "efectivo", d: efectivo.diferencia },
    { nombre: "dinero digital", d: digital.diferencia },
  ].filter((x) => x.d != null && Math.abs(x.d) >= 0.5);
  const sinDatos = efectivo.diferencia == null && digital.diferencia == null;
  const sinContar = efectivo.contado == null;
  const lados = [
    { titulo: "Efectivo en caja", Icono: Wallet, lado: efectivo, contadoLabel: "Contado", clase: "cj-texto", ajuste: ajustesEfectivo },
    { titulo: "Dinero digital", Icono: CreditCard, lado: digital, contadoLabel: "Saldo real", clase: "cj-azul", ajuste: ajustesCuenta },
  ];
  return (
    <section className="cj-tarjeta p-4">
      <h2 className="cj-texto text-base font-bold">Resumen del cierre</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {lados.map(({ titulo, Icono, lado, clase, ajuste }) => (
          <div key={titulo} className="min-w-0">
            <div className="cj-suave flex items-center gap-1.5 text-[12.5px]">
              <Icono className="size-4 shrink-0" />
              <span className="truncate">{titulo}</span>
            </div>
            <div className={cn("mt-1 truncate text-xl font-bold tabular-nums", clase)}>{pesos(valor(lado) + ajuste)}</div>
            {lado.contado == null && <div className="cj-suave text-[11px]">Esperado</div>}
          </div>
        ))}
      </div>
      <div className="cj-linea mt-3 border-t pt-3">
        {hayAjustes ? (
          <>
            <div>
              <div className="cj-suave text-[12.5px]">Total actualizado</div>
              <div className="cj-texto text-3xl font-bold tabular-nums">{pesos(valor(efectivo) + valor(digital) + ajustes)}</div>
            </div>
          </>
        ) : (
          <>
            <div className="cj-suave text-[12.5px]">{sinContar ? "Total esperado" : "Total del cierre"}</div>
            <div className="cj-texto text-3xl font-bold tabular-nums">{pesos(valor(efectivo) + valor(digital))}</div>
          </>
        )}
        {sinDatos ? (
          <div className="cj-suave mt-1 text-sm">Este cierre no registró el arqueo.</div>
        ) : diferencias.length === 0 ? null : (
          diferencias.map((x) => (
            <div key={x.nombre} className="cj-amarillo mt-1 flex items-center gap-1.5 text-sm font-semibold">
              <AlertTriangle className="size-4 shrink-0" /> {textoDiferencia(x.d as number)} en {x.nombre}
            </div>
          ))
        )}
      </div>
      <button
        type="button"
        aria-expanded={arqueo}
        onClick={() => setArqueo((v) => !v)}
        className="cj-linea cj-suave mt-3 flex min-h-11 w-full items-center justify-between border-t pt-2 text-sm font-semibold"
      >
        {hayAjustes ? "Ver arqueo original" : "Ver arqueo de caja"}
        <ChevronDown className={cn("size-5 transition-transform", arqueo && "rotate-180")} />
      </button>
      {arqueo && (
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          {lados.map(({ titulo, lado, contadoLabel }) => (
            <dl key={titulo} className="space-y-1.5 text-sm">
              <div className="cj-texto font-semibold">{titulo}</div>
              <div className="flex justify-between gap-3">
                <dt className="cj-suave">Esperado</dt>
                <dd className="cj-texto font-semibold tabular-nums">{pesos(lado.esperado)}</dd>
              </div>
              {lado.contado != null && (
                <div className="flex justify-between gap-3">
                  <dt className="cj-suave">{contadoLabel}</dt>
                  <dd className="cj-texto font-semibold tabular-nums">{pesos(lado.contado)}</dd>
                </div>
              )}
              {lado.diferencia != null && (
                <div className="flex justify-between gap-3">
                  <dt className="cj-suave">Diferencia</dt>
                  <dd className={cn("font-semibold tabular-nums", Math.abs(lado.diferencia) < 0.5 ? "cj-verde" : "cj-amarillo")}>
                    {Math.abs(lado.diferencia) < 0.5 ? "$0" : textoDiferencia(lado.diferencia)}
                  </dd>
                </div>
              )}
            </dl>
          ))}
          {hayAjustes && (
            <div className="cj-linea flex items-center justify-between gap-3 border-t pt-3 text-sm sm:col-span-2">
              <span className="cj-texto font-semibold">Cierre original</span>
              <span className="cj-texto font-bold tabular-nums">{pesos(valor(efectivo) + valor(digital))}</span>
            </div>
          )}
          {!sinDatos && (
            <div
              className={cn(
                "cj-linea flex items-center justify-center gap-1.5 border-t pt-3 text-sm font-semibold sm:col-span-2",
                diferencias.length === 0 ? "cj-verde" : "cj-amarillo",
              )}
            >
              {diferencias.length === 0 ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
              {diferencias.length === 0 ? "Arqueo sin diferencias" : "Arqueo con diferencias"}
            </div>
          )}
        </div>
      )}
      {ajustesDetalle && (
        <>
          <button
            type="button"
            aria-expanded={verAjustes}
            onClick={() => setVerAjustes((v) => !v)}
            className="cj-linea cj-suave mt-3 flex min-h-11 w-full items-center justify-between border-t pt-2 text-sm font-semibold"
          >
            Ver ajustes posteriores
            <ChevronDown className={cn("size-5 transition-transform", verAjustes && "rotate-180")} />
          </button>
          {verAjustes && (
            <div className="mt-1">
              {ajustesDetalle}
              <div className="cj-linea mt-3 flex items-center justify-between gap-3 border-t pt-3 text-sm">
                <span className="cj-texto font-semibold">Total de ajustes</span>
                <span className={cn("font-bold tabular-nums", ajustes < 0 ? "cj-rojo" : "cj-verde")}>
                  {ajustes > 0 ? "+" : ""}
                  {pesos(ajustes)}
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Sección plegable de la jornada, cerrada por defecto. El contenido va debajo, sin tarjeta que lo envuelva. */
export function SeccionJornada({
  titulo,
  detalle,
  total,
  tono = "violeta",
  Icono,
  vacia = false,
  children,
}: {
  titulo: string;
  detalle: string;
  total?: string | null;
  tono?: "violeta" | "verde" | "rojo" | "amarillo";
  Icono: React.ComponentType<{ className?: string }>;
  /** Sin registros: la tarjeta se muestra pero no se despliega. */
  vacia?: boolean;
  children: React.ReactNode;
}) {
  const [abierta, setAbierta] = React.useState(false);
  if (vacia)
    return (
      <div className="cj-tarjeta flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5">
        <Icono className={cn("size-5 shrink-0 opacity-60", `cj-${tono}`)} />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-[15px] font-semibold leading-tight">{titulo}</span>
          <span className="cj-suave block text-[12px]">{detalle}</span>
        </span>
      </div>
    );
  const color = `cj-${tono}`;
  return (
    <div>
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => setAbierta((v) => !v)}
        className="cj-tarjeta flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:scale-[0.99]"
      >
        <Icono className={cn("size-5 shrink-0", color)} />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-[15px] font-semibold leading-tight">{titulo}</span>
          <span className="cj-suave block text-[12px]">{detalle}</span>
        </span>
        {total && <span className={cn("shrink-0 text-base font-bold tabular-nums", color)}>{total}</span>}
        <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", abierta && "rotate-180")} />
      </button>
      {abierta && <div className="pb-1 pt-2">{children}</div>}
    </div>
  );
}

/** Filas simples separadas por líneas (adelantos, pendientes, facturación). */
export function FilasJornada({
  filas,
  vacio,
}: {
  filas: Array<{ id: string; titulo: string; detalle?: string | null; monto: string; claseMonto?: string; nota?: string | null; onClick?: () => void }>;
  vacio: string;
}) {
  if (filas.length === 0) return <p className="cj-suave px-1 text-sm">{vacio}</p>;
  return (
    <div className="cj-linea divide-y divide-[inherit] px-1">
      {filas.map((f) => (
        <div
          key={f.id}
          onClick={f.onClick}
          className={cn("cj-linea flex items-start justify-between gap-3 border-b py-2.5 last:border-b-0", f.onClick && "cursor-pointer")}
        >
          <div className="min-w-0">
            <div className="cj-texto truncate text-sm font-semibold">{f.titulo}</div>
            {f.detalle && <div className="cj-suave text-[12px]">{f.detalle}</div>}
            {f.nota && <div className="cj-amarillo text-[12px]">{f.nota}</div>}
          </div>
          <div className={cn("shrink-0 text-sm font-bold tabular-nums", f.claseMonto ?? "cj-texto")}>{f.monto}</div>
        </div>
      ))}
    </div>
  );
}

/** Correo → nombre del profesional del equipo, para no mostrar correos donde hay un nombre. */
/** Nombres ya cargados por negocio: al volver a abrir un cierre se ven al instante. */
const nombresCache = new Map<string, Record<string, string>>();

/** null mientras se cargan (para no mostrar el usuario y que después cambie por el nombre). */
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
      supabase.from("team_members").select("email,professional_id").eq("business_id", businessId),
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
      for (const t of (miembros.data ?? []) as Array<{ email: string | null; professional_id: string | null }>) {
        const nombre = t.professional_id ? nombres.get(t.professional_id) : null;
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
