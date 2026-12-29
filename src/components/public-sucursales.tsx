import * as React from "react";
import { Loader2, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCanalReserva } from "@/lib/canal-reserva";
import { identidadSucursal } from "@/lib/config-sucursal";

type Rama = { id: string; name: string; address: string | null; slug: string | null; is_principal: boolean | null; mantenimiento: boolean; portada: string | null };
type Datos = { nombre: string; logo: string | null; ramas: Rama[] };

/**
 * Enlace del negocio (myclippr.com/<negocio>): si tiene más de una sucursal, una pantalla para elegir en cuál reservar.
 * Cada sucursal es su propia página (myclippr.com/<negocio>/<sucursal>). Con una sola sucursal, o con ?preview=1 / ?sucursal=,
 * se muestra la página del negocio de siempre.
 */
export function ConElegirSucursal({ slug, children }: { slug: string; children: React.ReactNode }) {
  useCanalReserva(slug);
  const [datos, setDatos] = React.useState<Datos | null | undefined>(undefined);
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const saltar = params.get("preview") === "1" || params.has("sucursal");

  React.useEffect(() => {
    if (saltar) return;
    let vigente = true;
    void (async () => {
      try {
        const { data: neg } = await supabase.from("public_booking_businesses").select("id,name,avatar_url,logo_url,cover_url").eq("slug", slug).maybeSingle();
        const n = neg as { id?: string; name?: string | null; avatar_url?: string | null; logo_url?: string | null; cover_url?: string | null } | null;
        if (!n?.id) return void (vigente && setDatos(null));
        const { data: filas } = await (supabase.from("public_booking_branches" as any) as any).select("id,name,address,slug,is_principal").eq("business_id", n.id).order("name", { ascending: true });
        const ramas = ((filas ?? []) as Array<Omit<Rama, "mantenimiento" | "portada">>).filter((b) => b.slug);
        if (ramas.length < 2) return void (vigente && setDatos(null));
        const [{ data: pub }, { data: porSucursal }] = await Promise.all([
          supabase.from("public_booking_settings").select("schedule").eq("business_id", n.id).maybeSingle(),
          (supabase.from("public_booking_branch_settings" as any) as any).select("branch_id,schedule").eq("business_id", n.id),
        ]);
        const enMant = (sch: unknown) => ((sch as { _publicSiteStatus?: { maintenance?: boolean } } | null)?._publicSiteStatus?.maintenance ?? false) === true;
        const mapa = new Map(((porSucursal ?? []) as Array<{ branch_id: string; schedule: unknown }>).map((r) => [r.branch_id, enMant(r.schedule)]));
        const brandings = new Map(((porSucursal ?? []) as Array<{ branch_id: string; schedule: { _branding?: Record<string, unknown> } | null }>).map((r) => [r.branch_id, (r.schedule?._branding ?? null) as Record<string, unknown> | null]));
        const principalEnMant = enMant((pub as { schedule?: unknown } | null)?.schedule);
        if (!vigente) return;
        setDatos({
          nombre: n.name?.trim() || "",
          logo: n.avatar_url || n.logo_url || null,
          ramas: ramas.map((b) => ({
            ...b,
            mantenimiento: b.is_principal ? principalEnMant : (mapa.get(b.id) ?? false),
            portada: identidadSucursal(n, brandings.get(b.id) ?? null, !b.is_principal).portada,
          })),
        });
      } catch {
        if (vigente) setDatos(null);
      }
    })();
    return () => {
      vigente = false;
    };
  }, [slug, saltar]);

  if (saltar) return <>{children}</>;
  if (datos === undefined) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0b0a14] text-white">
        <Loader2 className="h-7 w-7 animate-spin text-violet-300" aria-label="Cargando" />
      </main>
    );
  }
  if (datos === null) return <>{children}</>;
  return (
    <main className="min-h-dvh bg-[#0b0a14] px-5 py-12 text-white">
      <div className="mx-auto flex max-w-sm flex-col items-center text-center">
        {datos.logo ? (
          <img src={datos.logo} alt={datos.nombre} className="h-24 w-24 rounded-full object-cover ring-1 ring-white/15" />
        ) : (
          <div className="grid h-24 w-24 place-items-center rounded-full bg-white/10 text-3xl font-bold">{datos.nombre.slice(0, 1) || "?"}</div>
        )}
        <h1 className="mt-4 text-2xl font-bold tracking-tight">{datos.nombre}</h1>
        <p className="mt-1 text-base text-white/65">Elegí la sucursal donde querés reservar</p>
        <div className="mt-6 w-full space-y-3">
          {datos.ramas.map((b) => (
            <a
              key={b.id}
              href={`/${slug}/${b.slug}`}
              className="block w-full overflow-hidden rounded-2xl bg-white/[0.06] text-left ring-1 ring-white/10 transition active:scale-[0.99]"
            >
              <div className="h-28 w-full bg-gradient-to-br from-violet-500/30 via-violet-400/10 to-sky-400/20">
                {b.portada ? <img src={b.portada} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
              </div>
              <div className="flex items-center gap-3 p-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-violet-500/20 text-violet-200">
                  <MapPin className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-base font-bold">{b.name.replace(/^sucursal\s+/i, "")}</span>
                    {b.mantenimiento ? <span className="shrink-0 rounded-full bg-yellow-400/15 px-2 py-0.5 text-xs font-semibold text-yellow-300">En mantenimiento</span> : null}
                  </span>
                  {b.address ? <span className="block text-sm text-white/60">{b.address}</span> : null}
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </main>
  );
}
