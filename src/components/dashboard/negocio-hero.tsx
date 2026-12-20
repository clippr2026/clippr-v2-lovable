import { acentoPublico } from "@/lib/color-acento";
import * as React from "react";
import { toast } from "sonner";
import { Loader2, Megaphone, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EVENTO_IDENTIDAD, guardarConfig, identidadSucursal, leerConfig, sucursalSecundaria } from "@/lib/config-sucursal";
import { useAuth } from "@/hooks/use-auth";
import { BarraEmojis } from "@/components/ui/barra-emojis";
import { PublicHero, AnnouncementBubble } from "@/components/public-hero";
import { normalizePublicDecor, type PublicDecorKey } from "@/components/public-decor";
import { normalizePublicNeon, type PublicNeonKey } from "@/lib/public-neon";
import { normalizePublicBg, pageBackground, type PublicBgKey } from "@/lib/public-theme";
import { getPublicFont, publicFontsStylesheet } from "@/lib/public-fonts";
import {
  ANNOUNCEMENT_MAX_CHARS,
  activeAnnouncement,
  announcementRemainingMs,
  formatRemaining,
} from "@/lib/announcement";

type HeroData = {
  name: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  avatarPosition: string;
  coverPosition: string;
  primary: string;
  secondary: string;
  accent: string;
  light: boolean;
  decor: PublicDecorKey;
  neon: PublicNeonKey;
  bg: PublicBgKey;
  fontKey: string | null;
  years: string;
  branding: Record<string, unknown>;
};

function yearsSince(raw: string | null | undefined): string {
  if (!raw) return "—";
  const start = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(start.getTime())) return "—";
  const now = new Date();
  let years = now.getFullYear() - start.getFullYear();
  const monthDiff = now.getMonth() - start.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < start.getDate())) years -= 1;
  return years >= 0 ? String(years) : "—";
}

// Encabezado de Inicio: es el mismo encabezado de la página pública (portada, logo con neón,
// nombre, estrellas, años, dibujos y colores del negocio). Además es el único lugar donde se
// escribe el anuncio público: aparece en la página pública arriba del logo y dura 24 horas.
export function NegocioHero({ businessId, children }: { businessId: string | null; children?: React.ReactNode }) {
  const { profile, activeBranchId, branches, branchesLoading } = useAuth();
  const canEdit = profile?.role !== "profesional";
  // Sucursal secundaria: su identidad comercial y su propio diseño y anuncio.
  const secundaria = sucursalSecundaria(branches, activeBranchId);
  const [data, setData] = React.useState<HeroData | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const campoAnuncio = React.useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = React.useState(false);

  // Si se cambia de sucursal mientras una carga sigue en curso, solo vale la última (antes una carga lenta de la
  // sucursal principal podía pisar a la de Recoleta y mostrar la portada de Monserrat).
  const cargaVigente = React.useRef(0);
  const load = React.useCallback(async () => {
    // Hasta saber qué sucursal está activa no se muestra nada: antes aparecía un instante la portada de la principal.
    if (!businessId || branchesLoading) return;
    const miCarga = ++cargaVigente.current;
    const [bizRes, settingsRes] = await Promise.all([
      supabase.from("businesses").select("name,logo_url,avatar_url,cover_url,business_start_date").eq("id", businessId).maybeSingle(),
      leerConfig(businessId, secundaria).then((c) => ({ data: { schedule: c.schedule } })),
    ]);
    if (!bizRes.data || miCarga !== cargaVigente.current) return;
    const biz = bizRes.data as {
      name: string | null;
      logo_url: string | null;
      avatar_url: string | null;
      cover_url: string | null;
      business_start_date: string | null;
    };
    const schedule = (settingsRes.data as { schedule?: Record<string, any> } | null)?.schedule;
    const branding: Record<string, any> =
      schedule && typeof schedule === "object" && typeof schedule._branding === "object" && schedule._branding ? schedule._branding : {};
    const colors = (branding.colors && typeof branding.colors === "object" ? branding.colors : {}) as Record<string, string>;
    const primary = colors.primary || colors.secondary || "#7c3aed";
    const identidad = identidadSucursal(biz, secundaria ? branding : null, !!secundaria);
    setData({
      name: identidad.nombre,
      avatarUrl: identidad.logo,
      coverUrl: identidad.portada,
      avatarPosition: typeof branding.avatar_position === "string" ? branding.avatar_position : "50% 50%",
      coverPosition: typeof branding.cover_position === "string" ? branding.cover_position : "50% 50%",
      primary,
      secondary: colors.secondary || primary,
      accent: acentoPublico(colors),
      light: branding.theme === "light",
      decor: normalizePublicDecor(branding.decor),
      neon: normalizePublicNeon(branding.neon),
      bg: normalizePublicBg(branding.bg_style),
      fontKey: typeof branding.font === "string" ? branding.font : null,
      years: yearsSince(secundaria ? (typeof branding.business_start_date === "string" ? branding.business_start_date : null) : biz.business_start_date),
      branding,
    });
  }, [businessId, secundaria, branchesLoading]);

  React.useEffect(() => {
    void load();
    window.addEventListener(EVENTO_IDENTIDAD, load);
    return () => window.removeEventListener(EVENTO_IDENTIDAD, load);
  }, [load]);

  // Reloj para el tiempo restante y para que el anuncio desaparezca solo a las 24 hs.
  React.useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const remaining = data ? announcementRemainingMs(data.branding, now) : 0;
  const text = data ? activeAnnouncement(data.branding, now) : "";

  async function persist(patch: Record<string, unknown>) {
    if (!businessId) return false;
    setSaving(true);
    // Se relee antes de guardar para no pisar lo que se haya cambiado en Configuración.
    // El anuncio es de la sucursal elegida (en la principal, el del negocio); se guarda donde se leyó.
    const { schedule: leida } = await leerConfig(businessId, secundaria);
    const schedule = (leida ?? {}) as Record<string, any>;
    const branding = (schedule._branding && typeof schedule._branding === "object" ? schedule._branding : {}) as Record<string, unknown>;
    const next = { ...schedule, _branding: { ...branding, ...patch } };
    const { error } = await guardarConfig(businessId, secundaria, next);
    setSaving(false);
    if (error) {
      toast.error("No se pudo guardar el anuncio");
      return false;
    }
    setData((d) => (d ? { ...d, branding: { ...d.branding, ...patch } } : d));
    setNow(Date.now());
    return true;
  }

  async function publish() {
    const value = draft.trim().slice(0, ANNOUNCEMENT_MAX_CHARS);
    if (!value) return toast.error("Escribí el anuncio antes de publicarlo");
    const ok = await persist({ profile_note: value, profile_note_active: true, profile_note_at: new Date().toISOString() });
    if (ok) {
      toast.success("Anuncio publicado por 24 horas");
      setEditing(false);
    }
  }

  async function remove() {
    const ok = await persist({ profile_note_active: false });
    if (ok) {
      toast.success("Anuncio quitado");
      setEditing(false);
    }
  }

  function openEditor() {
    if (!canEdit) return;
    setDraft(text);
    setEditing(true);
  }

  if (!data)
    return (
      <>
        <div className="mb-3 h-44 animate-pulse rounded-3xl bg-white/[0.03]" />
        {children}
      </>
    );

  const font = getPublicFont(data.fontKey);
  // En Inicio el logo es chico y está contra el borde: el globo arranca en el logo y crece hacia la derecha.
  const posicionGlobo = { className: "!left-0 !translate-x-0 lg:min-w-[210px] lg:max-w-[250px] lg:px-4 lg:py-2.5 lg:text-sm", tailClassName: "left-9 sm:left-11 lg:left-14" };
  const bubble = text ? (
    <AnnouncementBubble {...posicionGlobo}>
      {canEdit ? (
        <button type="button" onClick={openEditor} className="cursor-pointer text-center" title="Editar anuncio">
          {text}
        </button>
      ) : (
        text
      )}
    </AnnouncementBubble>
  ) : canEdit ? (
    <AnnouncementBubble {...posicionGlobo}>
      <button type="button" onClick={openEditor} className="flex cursor-pointer items-center justify-center gap-1.5 text-center" title="Escribir anuncio">
        <Megaphone className="h-3.5 w-3.5 shrink-0 text-violet-600 lg:h-5 lg:w-5" />
        <span>
          Escribí un anuncio
          <span className="block text-[10px] font-medium text-zinc-500 lg:text-xs">se muestra 24 hs</span>
        </span>
      </button>
    </AnnouncementBubble>
  ) : undefined;

  return (
    <div className="mb-3">
      {/* De borde a borde y con el mismo fondo que la página pública (compensa el margen de AppShell).
          Va por encima del resplandor de fondo de Inicio, para que no lo tiña. */}
      <div
        className="inicio-portada relative isolate z-[1] -mx-3 -mt-2 sm:-mx-5 sm:-mt-3 lg:-mx-6 lg:-mt-4"
        // El mismo fondo que la página pública del negocio (blanco o negro, con sus colores), sin importar si el
        // panel está en modo claro u oscuro. Abajo se desvanece y deja ver el fondo del panel (ver styles.css).
        style={{ ["--hero-fondo" as string]: pageBackground(data.bg, data.light, data.primary, data.secondary) } as React.CSSProperties}
      >
      {font ? <link rel="stylesheet" href={publicFontsStylesheet([font])} /> : null}
      <PublicHero
        compact
        small
        background="transparent"
        name={data.name}
        coverUrl={data.coverUrl}
        avatarUrl={data.avatarUrl}
        avatarPosition={data.avatarPosition}
        coverPosition={data.coverPosition}
        primary={data.primary}
        secondary={data.secondary}
        accent={data.accent}
        light={data.light}
        decor={data.decor}
        neon={data.neon}
        flat={data.bg === "liso"}
        entryEffect="none"
        playFx={false}
        effectRun={0}
        fontFamily={font?.family ?? null}
        years={data.years}
        bubble={bubble}
        extension={
          <>
            {text ? (
              <p className={"mb-2 px-1 text-xs " + (data.light ? "!text-zinc-600" : "text-white/70")}>
                Tu anuncio se ve en tu página pública y se borra solo en {formatRemaining(remaining)}.
              </p>
            ) : null}
            {children}
          </>
        }
      />
      </div>

      {editing ? (
        <div className="fixed inset-0 z-[300] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setEditing(false)}>
          <div
            className="w-full max-w-md space-y-4 rounded-3xl border border-violet-400/25 bg-[#0d0b14] p-5 text-white shadow-[0_0_60px_-18px_rgba(139,92,246,0.8)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Megaphone className="h-4 w-4 text-violet-300" /> Anuncio público
              </h3>
              <button type="button" onClick={() => setEditing(false)} className="rounded-full p-1.5 hover:bg-white/10" aria-label="Cerrar">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-white/55">
              Lo que escribas se muestra en tu página pública, arriba del logo, durante 24 horas. Después se borra solo.
            </p>
            <textarea
              ref={campoAnuncio}
              autoFocus
              value={draft}
              maxLength={ANNOUNCEMENT_MAX_CHARS}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ej: Hoy atendemos hasta las 22 hs"
              className="min-h-[88px] w-full resize-none rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-base text-white outline-none placeholder:text-white/35 focus:border-violet-300/50"
            />
            <div className="text-right text-[11px] text-white/45">
              {draft.length}/{ANNOUNCEMENT_MAX_CHARS}
            </div>
            <BarraEmojis campo={campoAnuncio} valor={draft} onChange={setDraft} maximo={ANNOUNCEMENT_MAX_CHARS} />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void publish()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Publicar por 24 hs
              </button>
              {text ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void remove()}
                  className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/70 hover:bg-white/10 disabled:opacity-60"
                >
                  Quitar
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
