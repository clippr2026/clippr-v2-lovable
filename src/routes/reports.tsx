import { createFileRoute, redirect } from "@tanstack/react-router";

// Pantalla retirada (Reportes de prueba, 13/12/2026): ningún menú ni enlace de la app la abría y mezclaba los cobros de todas las sucursales.
// Se deja solo la dirección, que lleva a la pantalla actual, por si alguien la tenía guardada.
export const Route = createFileRoute("/reports")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
