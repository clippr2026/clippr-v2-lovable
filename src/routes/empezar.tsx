import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, Gift, Store, UserRound, Users } from "lucide-react";
import { StartShell, startCardCls, startCardStyle } from "@/components/auth/start-shell";

export const Route = createFileRoute("/empezar")({
  head: () => ({
    meta: [
      { title: "Empezar — Clippr" },
      { name: "description", content: "Creá tu negocio, tu perfil de profesional o sumate como embajador de Clippr." },
    ],
  }),
  component: EmpezarPage,
});

const OPTIONS = [
  {
    tipo: "negocio",
    icon: Store,
    title: "Soy dueño",
    desc: "Creá y gestioná tu propio negocio.",
  },
  {
    tipo: "profesional",
    icon: UserRound,
    title: "Soy profesional",
    desc: "Creá tu perfil y encontrá oportunidades laborales.",
  },
  {
    tipo: "equipo",
    icon: Users,
    title: "Unirme a un equipo",
    desc: "Ingresá con un QR o código de invitación.",
  },
  {
    tipo: "embajador",
    icon: Gift,
    title: "Quiero ser embajador",
    desc: "Recomendá Clippr y ganá recompensas.",
  },
] as const;

function EmpezarPage() {
  return (
    <StartShell back={{ to: "/", label: "Volver" }}>
      <h1 className="font-display text-4xl font-bold leading-tight">¡Bienvenido!</h1>
      <p className="mt-2 text-lg text-white/65">Elegí cómo querés empezar.</p>

      <div className="mt-6 space-y-2.5">
        {OPTIONS.map((o) => (
          <Link
            key={o.tipo}
            {...(o.tipo === "equipo" ? { to: "/unirme" } : { to: "/crear-cuenta", search: { tipo: o.tipo } })}
            className={`${startCardCls} flex items-center gap-3.5 p-3 transition active:scale-[0.99]`}
            style={startCardStyle}
          >
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-violet-500/20 text-violet-300 ring-1 ring-violet-300/25">
              <o.icon className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xl font-semibold">{o.title}</span>
              <span className="block text-base text-white/60">{o.desc}</span>
            </span>
            <ChevronRight className="h-6 w-6 shrink-0 text-white/40" />
          </Link>
        ))}
      </div>

      <Link to="/bolsa-de-trabajo" className="mt-5 text-center text-base font-semibold text-violet-200 underline underline-offset-4">
        Ver la bolsa de trabajo
      </Link>

      <p className="mt-auto pt-6 text-center text-base text-white/60">
        ¿Ya tenés cuenta?{" "}
        <Link to="/login" className="font-semibold text-white underline underline-offset-4">
          Iniciar sesión
        </Link>
      </p>
    </StartShell>
  );
}
