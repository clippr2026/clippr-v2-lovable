import { createFileRoute, redirect } from "@tanstack/react-router";

// Pantalla retirada (Marketing de muestra, 13/12/2026): ningún menú ni enlace de la app la abría y solo mostraba carteles de «Próximamente».
// Se deja solo la dirección, que lleva a la pantalla actual, por si alguien la tenía guardada.
export const Route = createFileRoute("/marketing")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
