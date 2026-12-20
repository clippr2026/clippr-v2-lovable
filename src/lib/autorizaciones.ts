import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { hasCajaAuthorizationPassword, type CajaAuthorizationActionType } from "@/components/cash-register/caja-authorization";

// Autorizaciones del negocio (Configuración → Seguridad). Cada una tiene su interruptor: «activa» = tiene contraseña.
// Corregir cobros y anular ventas las valida el servidor dentro de cada operación. «Usar fondos del negocio» se valida
// con usar_fondos_negocio_v1 justo ANTES de registrar el movimiento (así no se tocan saldos sin la contraseña).

export type PedidoFondos = { businessId: string; concepto: string; importe: number; branchId?: string | null };
export type SolicitudFondos = { pedido: PedidoFondos; resolver: (ok: boolean) => void };

let anfitrion: ((s: SolicitudFondos) => void) | null = null;
export function registrarAnfitrionFondos(f: ((s: SolicitudFondos) => void) | null) {
  anfitrion = f;
}

/** Llamar antes de registrar un gasto, adelanto, liquidación u otro pago con origen «Fondos del negocio». Devuelve true si se puede seguir. */
export function pedirAutorizacionFondos(pedido: PedidoFondos): Promise<boolean> {
  return new Promise((resolver) => {
    if (!anfitrion) {
      // Sin la ventana montada (no debería pasar): se intenta sin contraseña y el servidor decide.
      void llamarFondos(pedido, null).then(
        () => resolver(true),
        () => resolver(false),
      );
      return;
    }
    anfitrion({ pedido, resolver });
  });
}

export async function llamarFondos(p: PedidoFondos, contrasena: string | null): Promise<void> {
  const { error } = await supabase.rpc("usar_fondos_negocio_v1" as any, {
    p_business_id: p.businessId,
    p_password: contrasena,
    p_concept: p.concepto,
    p_amount: p.importe,
    p_branch: p.branchId ?? null,
  });
  if (error) throw new Error(error.message || "No se pudo validar la autorización");
}

/** Dueño y socios no necesitan contraseña para usar fondos. Ante cualquier duda (error de red), se pide. */
export async function exentoDeClaveFondos(businessId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("exento_clave_fondos_v1" as any, { p_business: businessId });
  return !error && (data as unknown) === true;
}

/** ¿Esta autorización está activa en el negocio? null = todavía no se sabe. */
export function useAutorizacionActiva(businessId: string | null | undefined, tipo: CajaAuthorizationActionType): boolean | null {
  const [activa, setActiva] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!businessId) return;
    let vigente = true;
    hasCajaAuthorizationPassword(businessId, tipo)
      .then((v) => vigente && setActiva(v))
      .catch(() => vigente && setActiva(null));
    return () => {
      vigente = false;
    };
  }, [businessId, tipo]);
  return activa;
}
