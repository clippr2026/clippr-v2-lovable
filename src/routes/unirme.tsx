import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { UnirmePagina } from "@/components/equipo/unirme-pagina";

// Invitación al equipo: /unirme?c=CÓDIGO
export const Route = createFileRoute("/unirme")({
  validateSearch: (search: Record<string, unknown>): { c?: string } => ({ c: typeof search.c === "string" ? search.c : undefined }),
  // La vista previa del enlace (WhatsApp, etc.) muestra el negocio que invita, no Clippr.
  loaderDeps: ({ search }) => ({ c: search.c }),
  loader: async ({ deps }) => {
    if (!deps.c) return { negocio: null as string | null, logo: null as string | null };
    try {
      const { data } = await (supabase as unknown as { rpc: (n: string, a: unknown) => Promise<{ data: { business_name?: string; logo_url?: string | null } | null }> }).rpc("team_invitation_preview", { p_code: deps.c });
      return { negocio: data?.business_name ?? null, logo: data?.logo_url ?? null };
    } catch {
      return { negocio: null, logo: null };
    }
  },
  head: ({ loaderData }) => {
    const negocio = loaderData?.negocio ?? null;
    const titulo = negocio ? `${negocio} te invita a sumarte a su equipo` : "Te invitaron a sumarte al equipo · Clippr";
    const desc = negocio ? "Entrá con este enlace para aceptar la invitación." : "Entrá con este enlace para aceptar la invitación al equipo.";
    return {
      meta: [
        { title: titulo },
        { name: "robots", content: "noindex" },
        { name: "description", content: desc },
        { property: "og:title", content: titulo },
        { property: "og:description", content: desc },
        { name: "twitter:title", content: titulo },
        { name: "twitter:description", content: desc },
        ...(loaderData?.logo ? [{ property: "og:image", content: loaderData.logo }, { name: "twitter:card", content: "summary" }] : []),
      ],
    };
  },
  component: () => <UnirmePagina codigo={Route.useSearch().c} />,
});
