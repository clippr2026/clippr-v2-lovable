import { AutorizacionFondosAnfitrion } from "@/components/seguridad/autorizacion-fondos";
import { slugDeRutaCorta } from "@/lib/enlaces-publicos";
import * as React from "react";
import { DialogosClippr } from "@/components/ui/dialogos-clippr";
import { AvisoSelloFidelizacion } from "@/components/fidelizacion/aviso-sello";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { AuthProvider } from "@/hooks/use-auth";
import { VolverAInvitacion } from "@/components/equipo/volver-a-invitacion";
import { Toaster } from "@/components/ui/sonner";
import { NeonSkinFlag } from "@/components/neon-skin-flag";
import { ColorModeFlag } from "@/components/color-mode";
import { RegistroAceptacion } from "@/components/legal/registro-aceptacion";
import { COLOR_MODE_BOOT_SCRIPT } from "@/lib/color-mode";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="glass max-w-md w-full rounded-3xl p-8 text-center animate-fade-up">
        <div
          className="mx-auto h-14 w-14 rounded-2xl grid place-items-center font-display text-xl text-white"
          style={{
            background: "linear-gradient(135deg, oklch(0.7 0.22 245), oklch(0.65 0.27 305))",
            boxShadow: "0 12px 32px -8px oklch(0.65 0.27 290 / 0.55)",
          }}
        >
          404
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight text-foreground">
          Página no encontrada
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          La página que buscás no existe o fue movida.
        </p>
        <div className="mt-6 flex justify-center">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-medium text-white transition hover:brightness-110"
            style={{
              background: "linear-gradient(135deg, oklch(0.65 0.24 255), oklch(0.65 0.28 305))",
              boxShadow: "0 10px 26px -10px oklch(0.6 0.28 290 / 0.65)",
            }}
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  // Archivo de una versión anterior (se publicó una nueva con la pestaña abierta): se recarga sola una vez.
  React.useEffect(() => {
    const msg = String((error as { message?: string } | null)?.message ?? error ?? "");
    if (!/dynamically imported module|Importing a module script failed|error loading dynamically|MIME type/i.test(msg)) return;
    const ultima = Number(sessionStorage.getItem("clippr_recarga_version") ?? 0);
    if (Date.now() - ultima < 60_000) return;
    sessionStorage.setItem("clippr_recarga_version", String(Date.now()));
    window.location.reload();
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="glass max-w-md w-full rounded-3xl p-8 text-center animate-fade-up">
        <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
          Esta página no cargó
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo salió mal. Probá recargar o volvé al inicio.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-medium text-white transition hover:brightness-110"
            style={{
              background: "linear-gradient(135deg, oklch(0.65 0.24 255), oklch(0.65 0.28 305))",
            }}
          >
            Reintentar
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-xl glass glass-hover px-4 py-2 text-sm font-medium text-foreground"
          >
            Volver al inicio
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#0b0a14" },
      { title: "Clippr — Gestión para barberías y estudios de belleza" },
      { name: "description", content: "Suite premium para barberías, salones y estudios de belleza. Reservas, clientes, inventario y reportes — todo unificado." },
      { property: "og:title", content: "Clippr — Gestión para barberías y estudios de belleza" },
      { property: "og:description", content: "Suite premium para barberías, salones y estudios de belleza. Reservas, clientes, inventario y reportes — todo unificado." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Clippr — Gestión para barberías y estudios de belleza" },
      { name: "twitter:description", content: "Suite premium para barberías, salones y estudios de belleza. Reservas, clientes, inventario y reportes — todo unificado." },
    ],
    links: [
      { rel: "icon", type: "image/webp", href: "/clippr-powered-logo.webp?v=2" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Dos apps instalables (PWA): la de los clientes de Auro Stylo (reservas, con su logo) y la de
// quienes usan Clippr para gestionar el local. Cada pantalla enlaza el manifiesto que le toca.
function PwaLinks() {
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const buscar = useRouterState({ select: (st) => st.location.searchStr });
  // Página del turno abierta desde el correo (?k=): el manifiesto ya sale con el link del turno, porque iPhone lo lee
  // una sola vez al cargar y lo que se cambie después no cuenta.
  const linkTurno = pathname.startsWith("/gestion") ? new URLSearchParams(buscar).get("k") : null;
  const linkTurnoOk = linkTurno && /^[0-9a-f-]{36}$/i.test(linkTurno) ? linkTurno : null;
  // Local de la página pública (/negocio/<slug>, /reservar/<slug>); /auro-stylo y /gestion son de Auro Stylo.
  const match = pathname.match(/^\/(?:negocio|reservar)\/([a-z0-9-]{1,80})(?:\/|$)/i);
  const slugPagina = match && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(match[1]) ? match[1].toLowerCase() : slugDeRutaCorta(pathname);
  const slugLocal =
    pathname.startsWith("/auro-stylo") ||
    // Página del turno del cliente (link del correo): hoy solo Auro Stylo usa Clippr para sus clientes.
    pathname.startsWith("/gestion")
      ? "auro-stylo"
      : slugPagina;
  const nombre = slugLocal === "auro-stylo" ? "Auro Stylo" : null;
  return (
    <>
      {/* El manifest y el ícono salen del local (foto de perfil ACTUAL, leída de la base). */}
      <link
        rel="manifest"
        href={
          linkTurnoOk
            ? `/api/pwa-manifest?k=${linkTurnoOk}`
            : slugLocal
            ? `/api/pwa-manifest?slug=${slugLocal}${nombre ? `&name=${encodeURIComponent(nombre)}` : ""}${
                slugPagina ? `&start=${encodeURIComponent(`/negocio/${slugPagina}`)}` : ""
              }`
            : "/manifest-clippr.webmanifest"
        }
      />
      <link
        rel="apple-touch-icon"
        href={slugLocal ? `/api/pwa-icon?slug=${slugLocal}&size=180` : "/pwa/clippr-apple-180.png"}
      />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content={nombre ?? (slugLocal ? slugLocal : "Clippr")} />
      {/* "black": la barra de estado queda arriba, sin tapar el contenido de la app instalada. */}
      <meta name="apple-mobile-web-app-status-bar-style" content="black" />
    </>
  );
}

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: el script de modo claro agrega una clase antes de hidratar.
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: COLOR_MODE_BOOT_SCRIPT }} />
        <HeadContent />
        <PwaLinks />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Safari en iOS solo activa el pseudo-estado :active al tocar si detecta
  // que la página escucha eventos táctiles; sin esto, botones como el ☰ del
  // header no dan ningún feedback visual hasta que el click termina de
  // procesarse, reforzando la sensación de que "no respondió" al primer toque.
  React.useEffect(() => {
    document.addEventListener("touchstart", () => {}, { passive: true });
  }, []);

  // Después de publicar una versión nueva, una pestaña abierta de antes pide
  // pantallas con archivos que ya no existen y se queda en el logo de carga.
  // En ese caso se recarga sola (una vez por minuto como máximo) para tomar la versión nueva.
  React.useEffect(() => {
    const CLAVE = "clippr_recarga_version";
    const recargar = () => {
      const ultima = Number(sessionStorage.getItem(CLAVE) ?? 0);
      if (Date.now() - ultima < 60_000) return false;
      sessionStorage.setItem(CLAVE, String(Date.now()));
      window.location.reload();
      return true;
    };
    const esArchivoViejo = (msg: string) =>
      /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|is not a valid JavaScript MIME type/i.test(
        msg,
      );
    const onPreload = (e: Event) => {
      if (recargar()) e.preventDefault();
    };
    const onRechazo = (e: PromiseRejectionEvent) => {
      const msg = String((e.reason as { message?: string } | null)?.message ?? e.reason ?? "");
      if (esArchivoViejo(msg)) recargar();
    };
    window.addEventListener("vite:preloadError", onPreload);
    window.addEventListener("unhandledrejection", onRechazo);
    return () => {
      window.removeEventListener("vite:preloadError", onPreload);
      window.removeEventListener("unhandledrejection", onRechazo);
    };
  }, []);

  // Service worker de las apps instalables (PWA) y de las notificaciones push.
  React.useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // iOS Safari/PWA: al volver de otra pestaña (o del selector de apps), la
  // página puede restaurarse desde la bfcache con el compositor de WebKit
  // "dormido" — la pantalla se ve intacta pero no responde a ningún toque
  // hasta recargar manualmente. No hay forma de detectar esto con certeza,
  // así que en cada `pageshow`/`visibilitychange→visible` forzamos un
  // reflow + repaint real (toggle de transform, dura un frame, imperceptible)
  // para que WebKit vuelva a despachar eventos táctiles sin necesidad de
  // recargar. Es barato y no rompe nada si el touch ya andaba bien.
  React.useEffect(() => {
    const wakeUp = () => {
      const body = document.body;
      body.style.transform = "translateZ(0)";
      void body.offsetHeight;
      requestAnimationFrame(() => {
        body.style.transform = "";
      });
    };
    // Si estuvo un rato en segundo plano, iOS puede dejar la página "congelada" (se ve pero no responde) y ningún
    // arreglo de adentro la despierta: se recarga sola al volver. Si la persona estaba escribiendo algo, no se toca.
    let seFueA = 0;
    const AUSENCIA_MS = 3 * 60_000;
    const destrabar = () => {
      // Un cuadro que se cerró sin soltar el bloqueo de toques dejaría la pantalla muerta.
      const b = document.body;
      if (b.style.pointerEvents === "none" && !document.querySelector('[role="dialog"], [data-state="open"]')) b.style.pointerEvents = "";
    };
    const alVolver = () => {
      const ausente = seFueA ? Date.now() - seFueA : 0;
      seFueA = 0;
      destrabar();
      const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      const escribiendo = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && String(el.value ?? "").length > 0;
      if (ausente > AUSENCIA_MS && !escribiendo) {
        window.location.reload();
        return;
      }
      wakeUp();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) alVolver();
    };
    const onPageHide = () => {
      seFueA = Date.now();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") seFueA = Date.now();
      else if (document.visibilityState === "visible") alVolver();
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <NeonSkinFlag />
        <VolverAInvitacion />
        <ColorModeFlag />
        <RegistroAceptacion />
        <Outlet />
        <DialogosClippr />
        <AutorizacionFondosAnfitrion />
        <AvisoSelloFidelizacion />
        <Toaster position="top-right" visibleToasts={1} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
