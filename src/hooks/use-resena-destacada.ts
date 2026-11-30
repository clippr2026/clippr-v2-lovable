import * as React from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";

/** Reseña abierta desde un aviso (?resena=…) y cómo volver a la lista completa. */
export function useResenaDestacada() {
  const id = useRouterState({ select: (s) => (s.location.search as { resena?: string }).resena ?? null });
  const navigate = useNavigate();
  const verTodas = React.useCallback(() => {
    void navigate({ to: ".", search: (s: Record<string, unknown>) => ({ ...s, resena: undefined }), replace: true } as never);
  }, [navigate]);
  return { id, verTodas };
}
