import { createFileRoute, redirect } from "@tanstack/react-router";

// Pantalla retirada (maqueta vieja del Asesor IA, 13/12/2026): ningún menú ni enlace de la app la abría y mostraba datos de ejemplo, no los del negocio.
// Se deja solo la dirección, que lleva a la pantalla actual, por si alguien la tenía guardada.
export const Route = createFileRoute("/advisorl")({
  beforeLoad: () => {
    throw redirect({ to: "/advisor" });
  },
});
