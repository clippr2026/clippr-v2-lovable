import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

// Marco común de las pantallas de alta (/empezar, /crear-cuenta, /bienvenida): fondo oscuro de Clippr
// con luces violeta/azul, logo arriba y un botón para volver.
export function StartShell({
  back,
  header,
  solido,
  sinLuces,
  children,
}: {
  back?: { to: "/" | "/empezar" | "/login"; label: string };
  // Reemplaza el encabezado de siempre (volver + logo).
  header?: React.ReactNode;
  // Fondo liso, sin luces.
  solido?: boolean;
  sinLuces?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`relative min-h-screen w-full overflow-hidden bg-[#05040b] text-white ${solido ? "cj-hoja cj-texto" : ""}`}>
      <div className={`pointer-events-none absolute inset-0 in-[.modo-claro]:hidden ${sinLuces ? "hidden" : ""}`}>
        <div
          className="absolute -top-[30%] -left-[18%] h-[780px] w-[780px] rounded-full opacity-35"
          style={{ background: "radial-gradient(circle, oklch(0.52 0.22 260 / 0.58), transparent 70%)" }}
        />
        <div
          className="absolute -bottom-[32%] -right-[18%] h-[760px] w-[760px] rounded-full opacity-30"
          style={{ background: "radial-gradient(circle, oklch(0.58 0.24 310 / 0.48), transparent 70%)" }}
        />
      </div>
      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-6">
        {header ?? (
        <div className="flex items-center justify-between">
          {back ? (
            <Link
              to={back.to}
              aria-label={back.label}
              className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.06] text-white/80 ring-1 ring-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
          ) : (
            // Mismo ancho que el hueco de la derecha: así el logo queda centrado.
            <span className="w-11" />
          )}
          <img src="/clippr-logo-login.webp" alt="Clippr" className="h-12 w-12 object-contain" />
          <span className="w-11" />
        </div>
        )}
        <div className={`flex flex-1 flex-col ${solido ? "pt-4" : "pt-8"}`}>{children}</div>
      </div>
    </div>
  );
}

// Tarjeta de las páginas públicas (siempre oscuras): degradé azul/violeta con halo detrás, sin borde.
export const startCardCls = "start-card rounded-2xl bg-[#100e24]";
export const startCardStyle: React.CSSProperties = {
  backgroundImage:
    "radial-gradient(120% 100% at 100% 0%, rgba(79,125,255,.26), transparent 60%), radial-gradient(100% 90% at 0% 100%, rgba(139,92,246,.2), transparent 65%)",
  boxShadow:
    "inset 0 1px 0 rgba(255,255,255,.1), 0 0 38px -2px rgba(79,125,255,.34), 0 16px 42px -10px rgba(139,92,246,.5)",
};
