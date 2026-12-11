import { ComentariosProfesional } from "@/components/resenas/comentarios-profesional";
import { InstagramIcon } from "@/components/icons/instagram-icon";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { DateClippr } from "@/components/ui/date-clippr";
import { SelectClippr } from "@/components/ui/select-clippr";
import * as React from "react";
import { useAuth } from "@/hooks/use-auth";
import { avisarPerfilActualizado } from "@/lib/perfil-profesional";
import { Briefcase, Building2, Pencil, Cake, Camera, Star, Flag, Image as ImageIcon, Instagram, MapPin, MessageCircle, Plus, Tag, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { fmtRating } from "@/lib/rating";
import { useBlocker } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { unificarNombre } from "@/lib/nombre-cuenta";
import { AvatarCropper } from "@/components/settings/avatar-cropper";

const SUGGESTED = ["Corte", "Degradé", "Barba", "Color", "Alisado", "Diseños", "Niños"];
const MAX_SPECIALTIES = 8;
const MAX_BIO = 150;
// Foto que se muestra cuando la cuenta no tiene una cargada.
export type ApiFormulario = { guardar: () => Promise<boolean>; sucio: boolean; elegirFoto: () => void; quitarFoto: () => void };
const AVATAR_PREDETERMINADO = "/avatar-barbero.webp";
const MAX_PHOTOS = 3;
const NATIONALITIES = [
  "Argentina", "Bolivia", "Brasil", "Chile", "Colombia", "Cuba", "Ecuador", "España", "Italia", "México",
  "Paraguay", "Perú", "República Dominicana", "Uruguay", "Venezuela",
];

const inputCls =
  "pr-campo h-12 w-full min-w-0 max-w-full appearance-none rounded-xl pl-11 pr-3 text-base font-medium focus:outline-none";

type ProfileRow = {
  full_name: string;
  avatar_url: string | null;
  zone: string | null;
  experience_since: string | null;
  specialties: string[] | null;
  bio: string | null;
  instagram: string | null;
  nationality: string | null;
  photos: string[] | null;
};

function Label({ icon: Icon, children, extra }: { icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <span className="cj-texto mb-1 flex items-center justify-between gap-2 text-sm font-semibold">
      <span className="flex items-center gap-2">
        {Icon && <Icon className="cj-violeta h-4 w-4" />}
        {children}
      </span>
      {extra}
    </span>
  );
}


type RefDraft = { key: string; place: string; locality: string; from: string; to: string; instagram: string };
const MAX_REFS = 10;

function ReferencesEditor({ refs, setRefs }: { refs: RefDraft[]; setRefs: React.Dispatch<React.SetStateAction<RefDraft[]>> }) {
  // Se edita una referencia por vez en un borrador; recién al tocar "Agregar"/"Listo" pasa a la lista.
  const [draft, setDraft] = React.useState<RefDraft | null>(null);
  const mini = "pr-campo h-11 w-full min-w-0 rounded-xl px-3 text-base font-medium focus:outline-none";
  const patch = (p: Partial<RefDraft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const isEditing = draft !== null && refs.some((r) => r.key === draft.key);

  function confirm() {
    if (!draft) return;
    if (!draft.place.trim()) return toast.error("Escribí el nombre del lugar");
    setRefs((cur) => (cur.some((r) => r.key === draft.key) ? cur.map((r) => (r.key === draft.key ? draft : r)) : [...cur, draft]));
    setDraft(null);
  }

  return (
    <div>
      <Label icon={Building2} extra={<span className="cj-suave text-xs font-medium">{refs.length}/{MAX_REFS}</span>}>
        Referencias laborales
      </Label>
      <p className="cj-suave mb-2 text-sm">Lugares donde trabajaste.</p>
      <div className="space-y-2">
        {refs.map((r) => (
          <div key={r.key} className="cj-tarjeta flex items-center gap-2 py-1.5 pl-3.5 pr-1.5">
            <span className="cj-texto min-w-0 flex-1 truncate text-base font-semibold">{r.place}</span>
            <button
              type="button"
              aria-label="Editar referencia"
              onClick={() => setDraft({ ...r })}
              className="pr-opcion grid h-10 w-10 shrink-0 place-items-center rounded-full"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Quitar referencia"
              onClick={() => setRefs((cur) => cur.filter((x) => x.key !== r.key))}
              className="pr-opcion grid h-10 w-10 shrink-0 place-items-center rounded-full"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}

        {draft && (
          <div className="cj-tarjeta space-y-2.5 p-3">
            <input autoFocus value={draft.place} onChange={(e) => patch({ place: e.target.value.slice(0, 60) })} placeholder="Nombre del lugar" className={mini} />
            <input value={draft.locality} onChange={(e) => patch({ locality: e.target.value.slice(0, 60) })} placeholder="Localidad" className={mini} />
            <div className="grid grid-cols-2 gap-2">
              <label className="block min-w-0">
                <span className="cj-suave mb-1 block text-sm font-medium">Desde</span>
                <input type="month" value={draft.from} onChange={(e) => patch({ from: e.target.value })} className={`${mini} appearance-none !px-3 !text-[15px]`} style={{ WebkitAppearance: "none", width: "100%", minWidth: 0, maxWidth: "100%" }} />
              </label>
              <label className="block min-w-0">
                <span className="cj-suave mb-1 block text-sm font-medium">Hasta</span>
                <input type="month" value={draft.to} onChange={(e) => patch({ to: e.target.value })} className={`${mini} appearance-none !px-3 !text-[15px]`} style={{ WebkitAppearance: "none", width: "100%", minWidth: 0, maxWidth: "100%" }} />
              </label>
            </div>
            <input value={draft.instagram} onChange={(e) => patch({ instagram: e.target.value.slice(0, 30) })} placeholder="Instagram del lugar" className={mini} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraft(null)} className="pr-opcion h-11 flex-1 rounded-full text-sm font-semibold">
                Cancelar
              </button>
              <button type="button" onClick={confirm} className="pr-guardar h-11 flex-1 rounded-full text-sm font-bold">
                {isEditing ? "Listo" : "Agregar"}
              </button>
            </div>
          </div>
        )}

        {!draft && refs.length < MAX_REFS && (
          <button
            type="button"
            onClick={() => setDraft({ key: Math.random().toString(36).slice(2), place: "", locality: "", from: "", to: "", instagram: "" })}
            className="pr-agregar inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
          >
            <Plus className="h-4 w-4" /> Agregar referencia
          </button>
        )}
      </div>
    </div>
  );
}

// Botón para dejar una fecha vacía (en el celular el selector de fecha no trae «Borrar»).
function BorrarFecha({ visible, onClick }: { visible: boolean; onClick: () => void }) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Borrar fecha"
      className="cj-suave absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full"
    >
      <X className="h-4 w-4" />
    </button>
  );
}

// Ficha permanente del profesional: queda guardada aunque cambie de barbería.
export function ProfessionalProfileForm({ userId, defaultName, onDirtyChange, modo = "todo", sinBoton = false, registrar, simplificado = false, alCambiarFoto, basico = false }: { basico?: boolean; userId: string; defaultName: string; onDirtyChange?: (dirty: boolean) => void; modo?: "todo" | "personal" | "profesional"; sinBoton?: boolean; registrar?: (api: ApiFormulario) => void; simplificado?: boolean; alCambiarFoto?: (url: string) => void }) {
  // «personal»: foto, nombre y datos personales (para todas las cuentas). «profesional»: descripción, especialidades,
  // portafolio y reseñas. Cada modo guarda solo lo suyo.
  const verPersonal = modo !== "profesional";
  const verProf = modo !== "personal";
  // Perfil del propietario dentro de Equipo: sin WhatsApp, valoración, zona, referencias ni Instagram (los datos guardados no se tocan).
  // Con una cuenta en un negocio tampoco se piden zona, referencias laborales ni Instagram: eso es para quien busca trabajo.
  const { businessId: negocioDeLaCuenta } = useAuth();
  const verExtras = !simplificado && !negocioDeLaCuenta;
  const [existe, setExiste] = React.useState(true);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [name, setName] = React.useState(defaultName);
  const [avatar, setAvatar] = React.useState("");
  const [zone, setZone] = React.useState("");
  const [since, setSince] = React.useState("");
  const [nationality, setNationality] = React.useState("");
  const [birth, setBirth] = React.useState("");
  const [whatsapp, setWhatsapp] = React.useState("");
  const [specialties, setSpecialties] = React.useState<string[]>([]);
  const [adding, setAdding] = React.useState(false);
  const [newSpec, setNewSpec] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [instagram, setInstagram] = React.useState("");
  const [photos, setPhotos] = React.useState<string[]>([]);
  const [refs, setRefs] = React.useState<RefDraft[]>([]);
  const [cropSrc, setCropSrc] = React.useState<string | null>(null);
  const entradaFoto = React.useRef<HTMLInputElement>(null);
  const [workCropSrc, setWorkCropSrc] = React.useState<string | null>(null);
  // Foto que se está reemplazando (null: se agrega una nueva).
  const reemplazar = React.useRef<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [savedSnap, setSavedSnap] = React.useState<string | null>(null);
  const [reviews, setReviews] = React.useState<{ count: number; avg: number | null }>({ count: 0, avg: null });

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      void (async () => {
        const { data } = await (supabase as any).rpc("my_review_stats");
        const r = (data as Array<{ reviews_count: number; reviews_avg: number | null }> | null)?.[0];
        if (alive && r) setReviews({ count: r.reviews_count, avg: r.reviews_avg });
      })();
      const [pub, priv, refRows] = await Promise.all([
        (supabase as any)
          .from("professional_profiles")
          .select("full_name,avatar_url,zone,experience_since,specialties,bio,instagram,nationality,photos")
          .eq("user_id", userId)
          .maybeSingle(),
        (supabase as any).from("professional_private").select("birth_date,whatsapp").eq("user_id", userId).maybeSingle(),
        (supabase as any)
          .from("professional_references")
          .select("place_name,locality,from_date,to_date,instagram")
          .eq("user_id", userId)
          .order("from_date", { ascending: false, nullsFirst: false }),
      ]);
      if (!alive) return;
      const loadedRefs: RefDraft[] = ((refRows.data as Array<{ place_name: string; locality: string | null; from_date: string | null; to_date: string | null; instagram: string | null }> | null) ?? []).map((r) => ({
        key: Math.random().toString(36).slice(2),
        place: r.place_name,
        locality: r.locality ?? "",
        from: (r.from_date ?? "").slice(0, 7),
        to: (r.to_date ?? "").slice(0, 7),
        instagram: r.instagram ?? "",
      }));
      setRefs(loadedRefs);
      const row = pub.data as ProfileRow | null;
      setExiste(!!row);
      if (row) {
        setName(row.full_name);
        // Cuentas que quedaron con dos nombres distintos: vale el de «Mi perfil».
        void unificarNombre(supabase, userId, row.full_name).catch(() => {});
        setAvatar(row.avatar_url ?? "");
        setZone(row.zone ?? "");
        setSince(row.experience_since ?? "");
        setSpecialties(row.specialties ?? []);
        setBio(row.bio ?? "");
        setInstagram(row.instagram ?? "");
        setNationality(row.nationality ?? "");
        setPhotos(row.photos ?? []);
      }
      const pv = priv.data as { birth_date?: string | null; whatsapp?: string | null } | null;
      setSavedSnap(
        makeSnap({
          name: row?.full_name ?? defaultName, avatar: row?.avatar_url ?? "", zone: row?.zone ?? "", since: row?.experience_since ?? "",
          nationality: row?.nationality ?? "", birth: pv?.birth_date ?? "", whatsapp: pv?.whatsapp ?? "", specialties: row?.specialties ?? [],
          bio: row?.bio ?? "", instagram: row?.instagram ?? "", photos: row?.photos ?? [], refs: loadedRefs,
        }),
      );
      const p = priv.data as { birth_date: string | null; whatsapp: string | null } | null;
      if (p) {
        setBirth(p.birth_date ?? "");
        setWhatsapp(p.whatsapp ?? "");
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [userId]);

  async function uploadBlob(blob: Blob, folder: string): Promise<string | null> {
    const ext = blob.type === "image/jpeg" ? "jpg" : "webp";
    const path = `${userId}/${folder}${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("perfiles-profesionales")
      .upload(path, blob, { cacheControl: "3600", upsert: true, contentType: blob.type || "image/webp" });
    if (error) {
      toast.error("No se pudo subir la foto");
      return null;
    }
    return supabase.storage.from("perfiles-profesionales").getPublicUrl(path).data.publicUrl;
  }

  async function uploadAvatar(file: File) {
    setUploading(true);
    let url: string | null = null;
    try {
      url = await uploadBlob(file, "");
    } catch {
      toast.error("No se pudo subir la foto");
    } finally {
      setUploading(false);
    }
    if (url) {
      setAvatar(url);
      // La foto se guarda al instante: antes quedaba solo en pantalla hasta apretar «Guardar» y, si la persona
      // salía sin guardar, el equipo nunca la veía.
      void save({ avatar: url });
    }
  }

  async function addWorkPhoto(file: File) {
    const anterior = reemplazar.current;
    if (!anterior && photos.length >= MAX_PHOTOS) return;
    setUploading(true);
    let url: string | null = null;
    try {
      url = await uploadBlob(file, "trabajos/");
    } catch {
      toast.error("No se pudo subir la foto");
    } finally {
      setUploading(false);
    }
    if (url) {
      const actuales = latest.current.photos;
      setPhotos(anterior && actuales.includes(anterior) ? actuales.map((x) => (x === anterior ? url! : x)) : [...actuales, url].slice(0, MAX_PHOTOS));
      reemplazar.current = null;
    }
  }

  function addSpecialty(raw: string) {
    const value = raw.trim().slice(0, 24);
    if (!value) return;
    if (specialties.length >= MAX_SPECIALTIES) return toast.error(`Máximo ${MAX_SPECIALTIES} especialidades`);
    if (specialties.some((s) => s.toLowerCase() === value.toLowerCase())) return;
    setSpecialties((cur) => [...cur, value]);
  }

  // Valores más recientes de los campos: las subidas de fotos guardan solas, y sin esto guardaban lo que había en
  // pantalla cuando empezó la subida (pisando lo que se escribió mientras tanto).
  const latest = React.useRef({ name, avatar, zone, since, nationality, birth, whatsapp, specialties, bio, instagram, photos, refs });
  latest.current = { name, avatar, zone, since, nationality, birth, whatsapp, specialties, bio, instagram, photos, refs };

  const makeSnap = (f: typeof latest.current) =>
    JSON.stringify([
      f.name.trim(), f.avatar, f.zone.trim(), f.since, f.nationality, f.birth, f.whatsapp.replace(/\D/g, ""), f.specialties, f.bio.trim(),
      f.instagram.trim().replace(/^@/, ""), f.photos,
      f.refs.map((r) => [r.place.trim(), r.locality.trim(), r.from, r.to, r.instagram.trim().replace(/^@/, "")]),
    ]);
  const snap = makeSnap({ name, avatar, zone, since, nationality, birth, whatsapp, specialties, bio, instagram, photos, refs });
  const dirty = savedSnap !== null && snap !== savedSnap;

  // Cambios sin guardar: avisa al salir de la pantalla, al recargar o al cerrar la pestaña.
  useBlocker({
    shouldBlockFn: () => !window.confirm("Tenés cambios sin guardar. Si salís, se pierden. ¿Salir igual?"),
    disabled: !dirty,
    enableBeforeUnload: dirty,
  });
  React.useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  async function save(over?: { avatar?: string; photos?: string[] }): Promise<boolean> {
    const fallo = (mensaje: string) => {
      toast.error(mensaje);
      return false;
    };
    const f = { ...latest.current, ...(over?.avatar !== undefined ? { avatar: over.avatar } : {}), ...(over?.photos ? { photos: over.photos } : {}) };
    if (!f.name.trim()) return fallo("Ingresá tu nombre");
    if (f.refs.some((r) => !r.place.trim())) return fallo("Cada referencia necesita el nombre del lugar");
    setSaving(true);
    try {
      const camposProf = {
        zone: f.zone.trim() || null,
        experience_since: f.since || null,
        specialties: f.specialties,
        bio: f.bio.trim() || null,
        instagram: f.instagram.trim().replace(/^@/, "") || null,
        photos: f.photos,
      };
      const camposPersonales = { full_name: f.name.trim(), avatar_url: f.avatar || null, nationality: f.nationality || null };
      const [a, b] = await Promise.all([
        modo === "profesional"
          ? // Solo lo profesional: nombre y foto los guarda la parte personal (así no se pisan).
            (supabase as any).from("professional_profiles").update(camposProf).eq("user_id", userId)
          : modo === "personal"
            ? (supabase as any).from("professional_profiles").upsert(
                { user_id: userId, ...camposPersonales, ...(existe ? {} : { es_profesional: false, is_public: false, is_listed: false }) },
                { onConflict: "user_id" },
              )
            : (supabase as any).from("professional_profiles").upsert({ user_id: userId, ...camposPersonales, ...camposProf }, { onConflict: "user_id" }),
        modo === "profesional"
          ? Promise.resolve({ error: null })
          : (supabase as any).from("professional_private").upsert(
              { user_id: userId, birth_date: f.birth || null, whatsapp: f.whatsapp.replace(/\D/g, "") || null },
              { onConflict: "user_id" },
            ),
      ]);
      if (a.error || b.error) return fallo("No se pudo guardar tu perfil");
      if (modo !== "personal") {
      const del = await (supabase as any).from("professional_references").delete().eq("user_id", userId);
      if (del.error) return fallo("No se pudieron guardar tus referencias");
      if (f.refs.length > 0) {
        const ins = await (supabase as any).from("professional_references").insert(
          f.refs.map((r) => ({
            user_id: userId,
            place_name: r.place.trim(),
            locality: r.locality.trim() || null,
            from_date: r.from ? `${r.from}-01` : null,
            to_date: r.to ? `${r.to}-01` : null,
            instagram: r.instagram.trim().replace(/^@/, "") || null,
          })),
        );
        if (ins.error) return fallo("No se pudieron guardar tus referencias");
      }
      }
      setExiste(true);
      await unificarNombre(supabase, userId, f.name).catch(() => false);
      setSavedSnap(makeSnap(f));
      avisarPerfilActualizado();
      if (!sinBoton) toast.success(modo === "personal" ? "Datos guardados" : "Perfil guardado");
      return true;
    } catch {
      return fallo("No se pudo guardar tu perfil. Probá de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  const campoNacionalidad = (
      <label className="block">
        <Label extra={<span className="cj-suave text-xs font-medium">Opcional</span>}>Nacionalidad</Label>
        <span className="relative block">
          {simplificado ? (
            // En Equipo: lista con estilo Clippr (la nativa del celular se abre blanca).
            <SelectClippr
              icono={<Flag style={{ "--h": 215 } as React.CSSProperties} className="icono-tono h-5 w-5 shrink-0" />}
              opciones={[{ id: "", label: "Sin indicar" }, ...NATIONALITIES.map((n) => ({ id: n, label: n }))]}
              valor={nationality}
              onChange={setNationality}
            />
          ) : (
            <>
          <Flag style={{ "--h": 215 } as React.CSSProperties} className="icono-tono pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <select value={nationality} onChange={(e) => setNationality(e.target.value)} className={inputCls}>
            <option value="">Sin indicar</option>
            {NATIONALITIES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
            </>
          )}
        </span>
      </label>
  );

  // El botón «Guardar cambios» de la ventana que contiene este formulario guarda todo junto.
  React.useEffect(() => {
    registrar?.({
      guardar: () => (dirty ? save() : Promise.resolve(true)),
      sucio: dirty,
      elegirFoto: () => entradaFoto.current?.click(),
      quitarFoto: () => setAvatar(""),
    });
  });
  // La foto se cambia desde el encabezado de la ventana: se le avisa cada vez que cambia.
  React.useEffect(() => {
    if (!loading) alCambiarFoto?.(avatar);
  }, [avatar, loading, alCambiarFoto]);

  if (loading) return <div className="cj-suave py-10 text-center">Cargando…</div>;

  return (
    <div className="perfil-propio space-y-3">
      {((verPersonal && !simplificado) || (verExtras && reviews.count > 0)) && (
      <div className={verPersonal ? "cj-tarjeta p-3.5" : "cj-tarjeta px-3 py-1.5"}>
        <div className="flex items-center gap-4">
          {verPersonal ? (
          <label className="relative h-20 w-20 shrink-0 cursor-pointer">
            <span className="pr-campo grid h-20 w-20 place-items-center overflow-hidden rounded-full text-2xl font-semibold">
              <img src={avatar || AVATAR_PREDETERMINADO} alt={name} onError={(e) => { e.currentTarget.src = AVATAR_PREDETERMINADO; }} className="h-full w-full object-cover" />
            </span>
            <span className="pr-guardar absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full">
              <Camera className="h-4 w-4" />
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setCropSrc(URL.createObjectURL(f));
                e.currentTarget.value = "";
              }}
            />
          </label>
          ) : null}
          <div className="min-w-0 flex-1">
            {verPersonal ? (
              <>
                <div className="cj-texto text-base font-semibold">{uploading ? "Subiendo…" : avatar ? "Foto de perfil" : "Agregá tu foto"}</div>
                {avatar ? (
                  <button type="button" onClick={() => setAvatar("")} className="cj-rojo mt-1 text-sm font-semibold">
                    Quitar foto
                  </button>
                ) : null}
              </>
            ) : null}
            {verProf && verExtras && reviews.count > 0 && (
              <div className="mt-1">
                <ComentariosProfesional cantidad={reviews.count} promedio={reviews.avg} />
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {verPersonal && simplificado ? (
        <input
          ref={entradaFoto}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setCropSrc(URL.createObjectURL(f));
            e.currentTarget.value = "";
          }}
        />
      ) : null}

      {verPersonal && (
      <label className="block">
        <Label>{simplificado ? "Nombre" : "Nombre y apellido"}</Label>
        <span className="relative block">
          <UserRound style={{ "--h": 295 } as React.CSSProperties} className="icono-tono pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={inputCls} />
        </span>
      </label>
      )}

      {verProf && verExtras && (
      <label className="block">
        <Label>Zona</Label>
        <span className="relative block">
          <MapPin style={{ "--h": 20 } as React.CSSProperties} className="icono-tono pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input value={zone} onChange={(e) => setZone(e.target.value)} maxLength={60} placeholder="Ej: Palermo, CABA" className={inputCls} />
        </span>
      </label>
      )}

      {verPersonal && !basico && (
      <label className="block">
        <Label extra={<span className="cj-suave text-xs font-medium">Opcional</span>}>Fecha de nacimiento</Label>
        <span className="relative block">
          {simplificado ? (
            <DateClippr
              value={birth}
              onChange={setBirth}
              max={new Date().toLocaleDateString("sv-SE")}
              elegirAnio
              conHoy={false}
              placeholder="Sin indicar"
              className={birth ? "pr-12 text-base font-semibold" : "text-base font-semibold"}
              icono={<Cake style={{ "--h": 350 } as React.CSSProperties} className="icono-tono h-5 w-5 shrink-0" />}
            />
          ) : (
            <>
          <Cake style={{ "--h": 350 } as React.CSSProperties} className="icono-tono pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input type="date" value={birth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirth(e.target.value)} className={inputCls + (birth ? " pr-12" : "")} />
            </>
          )}
          <BorrarFecha visible={!!birth} onClick={() => setBirth("")} />
        </span>
      </label>
      )}

      {verPersonal && !basico && campoNacionalidad}

      {verProf && (
      <>
      <hr className="cj-linea" />

      <label className="block">
        <Label extra={<span className="cj-suave text-xs font-medium">Opcional · {bio.length}/{MAX_BIO}</span>}>Sobre mí</Label>
        <p className="cj-suave mb-1.5 text-sm">{simplificado ? "Presentate ante tus clientes." : "Se muestra en tu perfil y, si el negocio lo elige, en la página de reservas."}</p>
        <textarea
          value={bio}
          // Una descripción anterior más larga no se recorta sola: se puede acortar, no agrandar.
          onChange={(e) => setBio((antes) => (e.target.value.length <= Math.max(MAX_BIO, antes.length - 1) ? e.target.value : e.target.value.slice(0, MAX_BIO)))}
          maxLength={MAX_BIO}
          rows={simplificado ? 2 : 4}
          placeholder={simplificado ? "Contá brevemente sobre vos." : "Contá brevemente sobre vos y tu estilo de trabajo"}
          className="pr-campo w-full rounded-xl px-3.5 py-2.5 text-base focus:outline-none"
        />
      </label>

      <label className="block">
        <Label extra={<span className="cj-suave text-xs font-medium">Opcional</span>}>Trabajo en el rubro desde</Label>
        <span className="relative block">
          {simplificado ? (
            <DateClippr
              value={since}
              onChange={setSince}
              max={new Date().toLocaleDateString("sv-SE")}
              elegirAnio
              conHoy={false}
              placeholder="Sin indicar"
              className={since ? "pr-12 text-base font-semibold" : "text-base font-semibold"}
              icono={<Briefcase className="cj-violeta h-5 w-5 shrink-0" />}
            />
          ) : (
            <>
          <Briefcase className="cj-violeta pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSince(e.target.value)} className={inputCls + (since ? " pr-12" : "")} />
            </>
          )}
          <BorrarFecha visible={!!since} onClick={() => setSince("")} />
        </span>
      </label>

      <div>
        <Label icon={Tag} extra={<span className="cj-suave text-xs font-medium">Opcional · {specialties.length}/{MAX_SPECIALTIES}</span>}>
          Especialidades
        </Label>
        <div className="flex flex-wrap gap-2">
          {specialties.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpecialties((cur) => cur.filter((x) => x !== s))}
              aria-pressed="true"
              className="pr-opcion inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-sm font-semibold"
            >
              {s}
              <X className="h-4 w-4" />
            </button>
          ))}
          {specialties.length < MAX_SPECIALTIES && !adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="pr-agregar inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
            >
              <Plus className="h-4 w-4" /> Agregar
            </button>
          )}
        </div>
        {adding && specialties.length < MAX_SPECIALTIES && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              {SUGGESTED.filter((s) => !specialties.includes(s)).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => addSpecialty(s)}
                  className="pr-opcion h-9 rounded-full px-3.5 text-sm font-semibold"
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newSpec}
                onChange={(e) => setNewSpec(e.target.value.slice(0, 24))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSpecialty(newSpec);
                    setNewSpec("");
                  }
                }}
                placeholder={simplificado ? "Ej.: Corte, degradé, barba" : "Ej.: Corte clásico, degradé, color"}
                aria-label="Especialidad personalizada"
                className="pr-campo h-11 min-w-0 flex-1 rounded-xl px-3.5 text-base focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  addSpecialty(newSpec);
                  setNewSpec("");
                }}
                className="pr-agregar h-11 rounded-full px-4 text-sm font-semibold"
              >
                Sumar
              </button>
            </div>
          </div>
        )}
      </div>

      <div>
        <Label icon={ImageIcon} extra={<span className="cj-suave text-xs font-medium">Opcional · {photos.length}/{MAX_PHOTOS}</span>}>
          Portafolio
        </Label>
        <p className="cj-suave mb-1.5 text-sm">Mostrá tus trabajos.</p>
        <div className="grid grid-cols-3 gap-2">
          {photos.map((url) => (
            <div key={url} className="cj-linea relative aspect-square overflow-hidden rounded-xl border">
              <img src={url} alt="Trabajo" className="h-full w-full object-cover" />
              <label aria-label="Reemplazar foto" className="absolute bottom-1 right-1 grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-black/70" style={{ color: "#fff" }}>
                <Camera className="h-4 w-4" style={{ color: "#fff" }} />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      reemplazar.current = url;
                      setWorkCropSrc(URL.createObjectURL(f));
                    }
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => setPhotos((cur) => cur.filter((x) => x !== url))}
                aria-label="Quitar foto"
                className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="pr-agregar grid aspect-square cursor-pointer place-items-center rounded-xl">
              <Plus className="h-7 w-7" />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    reemplazar.current = null;
                    setWorkCropSrc(URL.createObjectURL(f));
                  }
                  e.currentTarget.value = "";
                }}
              />
            </label>
          )}
        </div>
      </div>

      {verExtras ? <ReferencesEditor refs={refs} setRefs={setRefs} /> : null}
      </>
      )}

      {verPersonal && verExtras && (
      <>
      <hr className="cj-linea" />

      <label className="block">
        <Label>WhatsApp</Label>
        <span className="relative block">
          <WhatsAppIcon style={{ color: "#25D366" }} className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input
            inputMode="tel"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value.replace(/[^\d+]/g, "").slice(0, 20))}
            placeholder="Ej: 5491155551234"
            className={inputCls}
          />
        </span>
      </label>
      </>
      )}

      {verProf && verExtras && (
      <label className="block">
        <Label>Instagram</Label>
        <span className="relative block">
          <InstagramIcon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
          <input value={instagram} onChange={(e) => setInstagram(e.target.value.slice(0, 30))} maxLength={30} placeholder="tu_usuario" className={inputCls} />
        </span>
      </label>
      )}

      {sinBoton ? null : (
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving || !dirty}
        className="pr-guardar h-12 w-full rounded-full text-base font-bold transition active:scale-[0.99] disabled:opacity-40"
      >
        {saving ? "Guardando…" : modo === "personal" ? "Guardar datos" : "Guardar perfil"}
      </button>
      )}

      {verProf && workCropSrc && (
        <AvatarCropper
          shape="square"
          size={640}
          quality={0.6}
          src={workCropSrc}
          onCancel={() => setWorkCropSrc(null)}
          onDone={(file) => {
            setWorkCropSrc(null);
            void addWorkPhoto(file);
          }}
        />
      )}

      {verPersonal && cropSrc && (
        <AvatarCropper
          size={256}
          quality={0.6}
          src={cropSrc}
          onCancel={() => setCropSrc(null)}
          onDone={(file) => {
            setCropSrc(null);
            void uploadAvatar(file);
          }}
        />
      )}
    </div>
  );
}
