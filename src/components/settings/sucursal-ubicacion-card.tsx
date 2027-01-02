import * as React from "react";
import { Check, ChevronDown, Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { inputCls } from "@/components/settings/shared";
import { distanceMeters } from "@/lib/fichaje";
import { cn } from "@/lib/utils";

type BranchLoc = {
  id: string;
  latitude: number | null;
  longitude: number | null;
  checkin_radius_m: number | null;
};

// Ubicación fija de cada sucursal para fichar con "Usar mi ubicación": se
// busca por la dirección de la sucursal o se pega un link / coordenadas de
// Google Maps (no depende de dónde esté parado quien la carga), se confirma
// en el mapa y define, junto con el radio (150 m por defecto), dónde se puede fichar.
type Candidate = { lat: number; lng: number; label: string };

// Acepta "-34.60, -58.38", links de Google Maps con @lat,lng / !3d..!4d.. / ?q=lat,lng.
function parseCoords(input: string): { lat: number; lng: number } | null {
  const text = decodeURIComponent(input.trim());
  const patterns = [
    /@(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/,
    /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /[?&](?:q|ll|query)=(-?\d{1,3}(?:\.\d+)?)[,+ ]+(-?\d{1,3}(?:\.\d+)?)/,
    /^(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

export async function geocodeAddress(address: string): Promise<Candidate | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ar&q=${encodeURIComponent(address)}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("No se pudo buscar la dirección.");
  const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
  if (!data.length) return null;
  return { lat: Number(data[0].lat), lng: Number(data[0].lon), label: data[0].display_name };
}

function osmEmbedUrl(c: { lat: number; lng: number }) {
  const d = 0.003;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${c.lng - d},${c.lat - d},${c.lng + d},${c.lat + d}&layer=mapnik&marker=${c.lat},${c.lng}`;
}

function mapsUrl(c: { lat: number; lng: number }) {
  return `https://www.google.com/maps?q=${c.lat},${c.lng}`;
}
/** Lo que necesita saber la ventana que la usa: si todavía busca, si hay un punto y si la persona lo confirmó. */
export type EstadoUbicacion = { buscando: boolean; hayPunto: boolean; confirmada: boolean };

// Ubicación de UNA sucursal para fichar, dentro de Editar. Al escribir la
// dirección, el mapa se actualiza solo con el punto encontrado; la ubicación
// se guarda junto con el resto al tocar "Guardar" (onPendingChange le avisa al
// padre qué punto guardar). El mapa se abre al tocar «Ubicación en el mapa»; al
// crear una sucursal (confirmar) se abre solo y pide «Sí, es acá». Si hace falta, se puede pegar un link o
// coordenadas de Google Maps. Si todavía no existen las columnas, no se muestra.
export function SucursalUbicacion({
  branchId,
  branchName,
  address,
  savedAddress,
  onPendingChange,
  confirmar = false,
  onEstado,
}: {
  /** null = sucursal que todavía no se creó (Agregar sucursal): no hay punto guardado. */
  branchId: string | null;
  branchName: string;
  address: string;
  savedAddress?: string | null;
  onPendingChange: (coords: { lat: number; lng: number } | null) => void;
  confirmar?: boolean;
  onEstado?: (e: EstadoUbicacion) => void;
}) {
  const [loaded, setLoaded] = React.useState(false);
  const [loc, setLoc] = React.useState<BranchLoc | null>(null);
  const [candidate, setCandidate] = React.useState<Candidate | null>(null);
  // Punto encontrado por la dirección que queda lejos del punto ya guardado: no lo reemplaza solo (puede ser una búsqueda equivocada).
  const [lejos, setLejos] = React.useState<Candidate | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [notFound, setNotFound] = React.useState(false);
  const [showPaste, setShowPaste] = React.useState(false);
  const [pasted, setPasted] = React.useState("");
  const [abierto, setAbierto] = React.useState(false);
  const [confirmada, setConfirmada] = React.useState(false);

  React.useEffect(() => {
    if (!branchId) {
      setLoc({ latitude: null, longitude: null } as unknown as BranchLoc);
      setLoaded(true);
      return;
    }
    let cancelled = false;
    void supabase
      .from("branches" as any)
      .select("id,latitude,longitude,checkin_radius_m")
      .eq("id", branchId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoc(error || !data ? null : (data as unknown as BranchLoc));
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  const hasLoc = loc?.latitude != null && loc?.longitude != null;

  // Cambió la dirección escrita: se vuelve a buscar sola (con una pausa corta).
  // Un punto pegado a mano rige hasta que se vuelva a tocar la dirección.
  React.useEffect(() => {
    if (!loaded || !loc) return;
    const trimmed = address.trim();
    setNotFound(false);
    setLejos(null);
    if (hasLoc && trimmed === (savedAddress ?? "").trim()) {
      setCandidate(null);
      setSearching(false);
      return;
    }
    if (trimmed.length < 5) {
      setCandidate(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    // Desde que cambia el texto el punto anterior ya no vale: se marca «buscando» aunque la consulta salga recién después de la pausa.
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const found = await geocodeAddress(trimmed);
        if (cancelled) return;
        // Con un punto ya guardado (el que usa el fichaje), una búsqueda que cae a más de 1 km no lo pisa sin confirmar.
        if (found && hasLoc && distanceMeters({ lat: loc.latitude as number, lng: loc.longitude as number }, found) > 1000) {
          setCandidate(null);
          setLejos(found);
          setNotFound(false);
        } else {
          setCandidate(found);
          setNotFound(!found);
        }
      } catch {
        if (!cancelled) {
          setCandidate(null);
          setNotFound(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, loaded, hasLoc]);

  React.useEffect(() => {
    onPendingChange(candidate ? { lat: candidate.lat, lng: candidate.lng } : null);
    setConfirmada(false);
    if (candidate && confirmar) setAbierto(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidate]);

  const hayPunto = candidate != null || hasLoc;
  React.useEffect(() => {
    onEstado?.({ buscando: searching, hayPunto, confirmada });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, hayPunto, confirmada]);

  function usePasted() {
    const parsed = parseCoords(pasted);
    if (!parsed) {
      toast.error("No pude leer coordenadas. Pegá un link largo de Google Maps o 'latitud, longitud'.");
      return;
    }
    setNotFound(false);
    setCandidate({ ...parsed, label: "Coordenadas ingresadas" });
    setShowPaste(false);
    setPasted("");
  }

  if (!loc) return null;

  const point = candidate ?? (hasLoc ? { lat: loc.latitude as number, lng: loc.longitude as number } : null);
  // Sin dirección ni punto guardado (por ejemplo, una sucursal recién creada): no se muestra nada del mapa.
  if (!point && !searching && !notFound && address.trim().length === 0) return null;

  const estado = searching
    ? "Buscando la dirección…"
    : lejos
      ? "Revisar: la dirección nueva queda lejos"
      : notFound && !candidate
        ? "No encontré esa dirección"
        : confirmada
          ? "Confirmada"
          : candidate
            ? confirmar
              ? "Confirmá que sea el lugar"
              : "Nueva ubicación: se guarda con los cambios"
            : "Verificar que sea correcta";
  const alerta = !searching && (lejos != null || (notFound && !candidate));

  return (
    <div className="su-ubicacion overflow-hidden rounded-2xl">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left">
        {searching ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-violet-300" /> : <MapPin className="h-5 w-5 shrink-0 text-violet-300" />}
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold leading-tight">Ubicación en el mapa</span>
          <span className={cn("block text-sm", alerta ? "text-amber-300" : confirmada ? "text-emerald-300" : "text-white/60")}>{estado}</span>
        </span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-white/60 transition-transform", abierto && "rotate-180")} />
      </button>
      {abierto ? (
        <div className="space-y-2.5 px-3.5 pb-3.5">
          {!searching && lejos ? (
            <div className="text-sm text-amber-300">
              La dirección nueva quedó a más de 1 km del punto guardado, así que no lo cambié.{" "}
              <button type="button" className="underline" onClick={() => { setCandidate(lejos); setLejos(null); }}>
                Usar el punto de la dirección nueva
              </button>
            </div>
          ) : null}
          {!searching && notFound && !candidate ? (
            <div className="text-sm text-amber-300">Probá agregando la ciudad o pegá un link de Google Maps.</div>
          ) : null}
          {point ? (
            <>
              {candidate?.label ? <div className="text-sm text-white/75">{candidate.label.split(",").slice(0, 4).join(",")}</div> : null}
              {/* El mapa ya trae la atribución de OpenStreetMap, que es obligatoria: no taparla ni recortarla. */}
              <iframe title={`Mapa de ${branchName}`} src={osmEmbedUrl(point)} loading="lazy" className="h-[220px] w-full rounded-xl border-0" />
              {confirmar && !searching ? (
                <button
                  type="button"
                  onClick={() => { setConfirmada(true); setAbierto(false); }}
                  className="pr-opcion inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-base font-semibold"
                >
                  <Check className="h-4 w-4" /> Sí, es acá
                </button>
              ) : null}
            </>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 text-sm">
            {point ? (
              <a href={mapsUrl(point)} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center font-semibold text-violet-300">
                Ver en Google Maps
              </a>
            ) : null}
            <button type="button" onClick={() => setShowPaste((v) => !v)} className="inline-flex min-h-9 items-center font-semibold text-violet-300">
              No es el lugar
            </button>
          </div>
          {showPaste ? (
            <div className="flex items-center gap-2">
              <input
                className={`${inputCls} !h-11 flex-1 !rounded-full`}
                placeholder="Link de Google Maps o «lat, lng»"
                aria-label="Link de Google Maps o coordenadas"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
              <button type="button" onClick={usePasted} className="pr-opcion h-11 shrink-0 rounded-full px-4 text-sm font-semibold">
                Usar
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
