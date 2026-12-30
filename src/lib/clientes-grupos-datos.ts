import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";

export type FilaGrupo = { client_id: string; grupo: string; cada_dias: number | string | null; ultima_visita: string | null; dias_visitas: number | null; gasto: number | string | null };

/** El grupo de cada cliente de la sucursal (null = todas), de a 1.000: la base no devuelve más por pedido. */
export const gruposDeClientes = (businessId: string, branchId: string | null) =>
  fetchAllRows<FilaGrupo>((from, to) =>
    (supabase.rpc as any)("clippr_clientes_grupos_v1", { p_business_id: businessId, p_branch_id: branchId })
      .order("client_id", { ascending: true })
      .range(from, to),
  );
