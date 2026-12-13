import { createFileRoute, redirect } from "@tanstack/react-router";
import { EMPTY_CASH_REGISTER_SEARCH } from "@/lib/cash-register-search";

// Pantalla retirada (versión vieja de Caja, 13/12/2026): ningún menú ni enlace de la app la abría y cerraba y reabría la caja sin distinguir sucursal.
// Se deja solo la dirección, que lleva a la pantalla actual, por si alguien la tenía guardada.
export const Route = createFileRoute("/cash-register-liquidaciones-compacto")({
  beforeLoad: () => {
    throw redirect({ to: "/cash-register", search: EMPTY_CASH_REGISTER_SEARCH });
  },
});
