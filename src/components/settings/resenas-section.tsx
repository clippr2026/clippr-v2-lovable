import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Info, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { guardarConfigActual, leerConfigActual } from "@/lib/config-sucursal";
import { useAuth } from "@/hooks/use-auth";
import { Toggle } from "@/components/settings/shared";
import { SelectClippr } from "@/components/ui/select-clippr";
import { textoCantidad } from "@/lib/texto-resenas";
import { TarjetaResena } from "@/components/resenas/tarjeta-resena";
import { ResumenPuntaje } from "@/components/resenas/resumen-puntaje";
import { useResenaDestacada } from "@/hooks/use-resena-destacada";
import {
  SIN_FILTROS,
  claveProfesional,
  filtrarResenas,
  resumenResenas,
  visibilidadResenas,
  type Filtros,
  type ResenaNegocio,
  type Visibilidad,
} from "@/lib/resenas-negocio";

const POR_PAGINA = 20;
const COLUMNAS = "id,professional_id,professional_name,client_name,rating,comment,review_date,created_at,status,source,verified,service_name,branch_id,business_reply,professional_reply";

function hoyAR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

export function ResenasSection() {
  const { businessId, activeBranchId } = useAuth();
  const [cargando, setCargando] = useState(true);
  const [lista, setLista] = useState<ResenaNegocio[]>([]);
  const [equipo, setEquipo] = useState<{ id: string; is_active: boolean | null }[]>([]);
  const [sucursales, setSucursales] = useState<{ id: string; name: string }[]>([]);
  const [denunciadas, setDenunciadas] = useState<Set<string>>(new Set());
  const [visibilidad, setVisibilidad] = useState<Visibilidad>({ negocio: true, profesionales: true });
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [cuantas, setCuantas] = useState(POR_PAGINA);
  const destacada = useResenaDestacada();

  const cargar = useCallback(async () => {
    if (!businessId) return;
    const resenas: ResenaNegocio[] = [];
    // De a mil: se traen todas.
    for (let desde = 0; ; desde += 1000) {
      let consulta = (supabase.from("reviews" as any) as any).select(COLUMNAS).eq("business_id", businessId);
      // Solo las reseñas de la sucursal elegida (una sucursal nueva arranca sin reseñas).
      if (activeBranchId) consulta = consulta.eq("branch_id", activeBranchId);
      const { data, error } = await consulta
        .order("review_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(desde, desde + 999);
      if (error) {
        toast.error("No se pudieron cargar las reseñas");
        break;
      }
      resenas.push(...((data ?? []) as ResenaNegocio[]));
      if ((data ?? []).length < 1000) break;
    }
    const [em, su, de, aj] = await Promise.all([
      supabase.from("employees").select("id,is_active").eq("business_id", businessId),
      (supabase.from("branches" as any) as any).select("id,name").eq("business_id", businessId),
      (supabase.from("review_reports" as any) as any).select("review_id"),
      leerConfigActual(businessId),
    ]);
    setLista(resenas);
    setEquipo((em.data ?? []) as { id: string; is_active: boolean | null }[]);
    setSucursales((su.data ?? []) as { id: string; name: string }[]);
    setDenunciadas(new Set(((de.data ?? []) as { review_id: string }[]).map((x) => x.review_id)));
    setVisibilidad(visibilidadResenas(aj.data?.schedule));
    setCargando(false);
  }, [businessId, activeBranchId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function cambiarVisibilidad(cambios: Partial<Visibilidad>) {
    if (!businessId) return;
    const antes = visibilidad;
    const nueva = { ...visibilidad, ...cambios };
    setVisibilidad(nueva);
    // Se relee antes de guardar para no pisar otras configuraciones.
    const { data, error: errorLectura } = await leerConfigActual(businessId);
    const schedule = (data?.schedule ?? {}) as Record<string, unknown>;
    const { error } = errorLectura
      ? { error: errorLectura }
      : await guardarConfigActual(businessId, { ...schedule, _reviews: { show_business: nueva.negocio, show_pros: nueva.profesionales } });
    if (error) {
      setVisibilidad(antes);
      toast.error("No se pudo guardar");
    } else toast.success("Guardado");
  }

  const activos = useMemo(() => new Set(equipo.filter((e) => e.is_active !== false).map((e) => e.id)), [equipo]);
  const profesionales = useMemo(() => {
    const m = new Map<string, string>();
    lista.forEach((r) => {
      const k = claveProfesional(r);
      if (k && !m.has(k)) m.set(k, `${r.professional_name ?? "Profesional"}${r.professional_id && activos.has(r.professional_id) ? "" : " (anterior)"}`);
    });
    return [...m].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [lista, activos]);

  const hoy = hoyAR();
  const resumen = resumenResenas(lista);
  const pendientes = lista.filter((r) => r.status === "pending");
  const sinPendientes = lista.filter((r) => r.status !== "pending");
  const filtradas = filtrarResenas(sinPendientes, filtros, hoy);
  const filtrar = (cambios: Partial<Filtros>) => {
    setFiltros((f) => ({ ...f, ...cambios }));
    setCuantas(POR_PAGINA);
  };
  const tarjeta = (r: ResenaNegocio) => (
    <TarjetaResena
      key={r.id}
      r={r}
      denunciada={denunciadas.has(r.id)}
      detalle={`${r.professional_name ? `Atendido por ${r.professional_name}${r.professional_id && activos.has(r.professional_id) ? "" : " (ya no está en el equipo)"}` : "Sin profesional"}${r.service_name ? ` · ${r.service_name}` : ""}`}
      onCambio={(c) => setLista((l) => l.map((x) => (x.id === r.id ? { ...x, ...c } : x)))}
      onDenunciada={() => setDenunciadas((s) => new Set(s).add(r.id))}
    />
  );

  const una = destacada.id ? lista.find((r) => r.id === destacada.id) : undefined;

  if (cargando)
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="cj-violeta h-6 w-6 animate-spin" />
      </div>
    );

  return (
    <div className="pr-editor space-y-4 pb-24">
      <section className="cj-tarjeta px-3.5 pt-3.5">
        <h2 className="cj-texto pb-1 text-base font-bold">Visibilidad en tu página</h2>
        {(
          [
            { clave: "negocio", titulo: "Mostrar reputación del negocio", detalle: "Estrellas y reseñas del local en tu página." },
            { clave: "profesionales", titulo: "Mostrar reputación de los profesionales", detalle: "Estrellas y reseñas de tu equipo en tu página." },
          ] as const
        ).map((o) => (
          <div key={o.clave} className="cj-linea flex items-center gap-3 border-t py-3">
            <div className="min-w-0 flex-1">
              <div className="cj-texto text-sm font-bold">{o.titulo}</div>
              <div className="cj-suave mt-0.5 text-sm leading-snug">{o.detalle}</div>
            </div>
            <Toggle on={visibilidad[o.clave]} onChange={(v) => void cambiarVisibilidad({ [o.clave]: v })} />
          </div>
        ))}
        <p className="cj-linea cj-suave flex items-start gap-2 border-t py-3 text-xs leading-snug">
          <Info className="cj-violeta mt-0.5 h-3.5 w-3.5 shrink-0" />
          Ocultar la reputación no elimina las reseñas ni modifica las puntuaciones históricas.
        </p>
      </section>

      <ResumenPuntaje {...resumen} />

      {una ? (
        <section className="space-y-2">
          <h2 className="cj-texto text-base font-bold">Reseña del aviso</h2>
          {tarjeta(una)}
          <button type="button" onClick={destacada.verTodas} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">Ver todas las reseñas</button>
        </section>
      ) : null}

      {!una && pendientes.length > 0 ? (
        <section className="space-y-2">
          <h2 className="cj-texto text-base font-bold">Pendientes ({pendientes.length})</h2>
          {pendientes.map(tarjeta)}
        </section>
      ) : null}

      <section className={una ? "hidden" : "space-y-2"}>
        <h2 className="cj-texto text-base font-bold">Reseñas recibidas</h2>
        <div className="cj-menu flex justify-between gap-1 rounded-full p-1">
          {(
            [
              ["todas", "Todas"],
              ["respondidas", "Respondidas"],
              ["sin", "Sin responder"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filtros.respuesta === id} onClick={() => filtrar({ respuesta: id })} className="cj-chip h-8 flex-auto !px-2 !py-0 !text-[0.78rem]">
              {label} {filtrarResenas(sinPendientes, { ...filtros, respuesta: id }, hoy).length}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <SelectClippr compact className={sucursales.length > 1 ? "" : "col-span-2"} opciones={[{ id: "", label: "Profesionales" }, ...profesionales]} valor={filtros.profesional} onChange={(v) => filtrar({ profesional: v })} />
          {sucursales.length > 1 ? (
            <SelectClippr compact opciones={[{ id: "", label: "Sucursales" }, ...sucursales.map((s) => ({ id: s.id, label: s.name }))]} valor={filtros.sucursal} onChange={(v) => filtrar({ sucursal: v })} />
          ) : null}
          <SelectClippr compact opciones={[{ id: "todo", label: "Siempre" }, { id: "30", label: "30 días" }, { id: "90", label: "90 días" }, { id: "365", label: "1 año" }]} valor={filtros.periodo} onChange={(v) => filtrar({ periodo: v as Filtros["periodo"] })} />
          <SelectClippr compact opciones={[{ id: "0", label: "Todas ★" }, ...[5, 4, 3, 2, 1].map((n) => ({ id: String(n), label: n === 1 ? "1 estrella" : `${n} estrellas` }))]} valor={String(filtros.estrellas)} onChange={(v) => filtrar({ estrellas: Number(v) })} />
        </div>
        {filtradas.slice(0, cuantas).map(tarjeta)}
        {filtradas.length === 0 ? <p className="cj-tarjeta cj-suave p-6 text-center text-sm">No hay reseñas con esos filtros.</p> : null}
        {filtradas.length > cuantas ? (
          <button type="button" onClick={() => setCuantas((n) => n + POR_PAGINA)} className="pr-agregar h-11 w-full rounded-xl text-sm font-bold">Cargar más reseñas</button>
        ) : null}
      </section>
    </div>
  );
}
