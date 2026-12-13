import { supabase } from "@/integrations/supabase/client";
import { getScheduledProfessionalsForDate } from "@/lib/presentismo";
import { getSinFichaje } from "@/lib/fichaje-opcional";

function todayKey(date = new Date()) {
  return date.toLocaleDateString("sv-SE");
}

// Un profesional no puede cobrar servicios hasta que ficha su entrada del día — el bloqueo vale para todos: él mismo, el dueño
// y la recepción cuando cobran en su nombre. En un local que USA el fichaje (alguien fichó en los últimos 14 días) se exige también
// un día en que el local está cerrado o el profesional tiene el día libre. En un local que no usa el fichaje, solo se exige a quien
// figura en el horario de hoy (como siempre), así no se frena a quien nunca ficha.
// Tampoco se exige al administrador general, al dueño ni a los socios cuando además atienden como barberos: no ficha su propia jornada.
// Si una consulta falla, no se frena la venta por un dato que no se pudo confirmar.
export async function isAdminGeneralBarber(
  businessId: string,
  employeeId: string,
): Promise<boolean> {
  const { data: tm } = await supabase
    .from("team_members")
    .select("id")
    .eq("business_id", businessId)
    .eq("professional_id", employeeId)
    .in("role", ["admin_general", "owner", "socio"])
    .limit(1)
    .maybeSingle();
  if (tm) return true;
  const { data: prof } = await supabase
    .from("profiles")
    .select("id")
    .eq("business_id", businessId)
    .eq("employee_id", employeeId)
    .in("role", ["admin_general", "owner", "socio"])
    .limit(1)
    .maybeSingle();
  if (prof) return true;
  // La misma persona tiene una ficha de profesional por sucursal, pero el equipo solo vincula una (por ejemplo, la
  // de Monserrat). En las demás sucursales se la reconoce por su usuario: dueño del negocio o socio/administrador.
  const { data: emp } = await supabase
    .from("employees")
    .select("user_id")
    .eq("id", employeeId)
    .maybeSingle();
  const userId = (emp as { user_id?: string | null } | null)?.user_id;
  if (!userId) return false;
  const { data: biz } = await supabase.from("businesses").select("owner_id").eq("id", businessId).maybeSingle();
  if ((biz as { owner_id?: string | null } | null)?.owner_id === userId) return true;
  const { data: tmUser } = await supabase
    .from("team_members")
    .select("id")
    .eq("business_id", businessId)
    .eq("auth_user_id", userId)
    .in("role", ["admin_general", "owner", "socio"])
    .limit(1)
    .maybeSingle();
  return Boolean(tmUser);
}

export async function assertProfessionalClockedIn(
  businessId: string,
  branchId: string | null,
  employeeId: string,
): Promise<void> {
  if (await isAdminGeneralBarber(businessId, employeeId)) return;
  // Profesional sin fichaje obligatorio (lo decide el negocio en Equipo): cobra sin fichar.
  if ((await getSinFichaje(businessId)).has(employeeId)) return;

  const today = todayKey();
  const dayStart = new Date(`${today}T00:00:00`).toISOString();
  const { data: session, error } = await supabase
    .from("work_sessions" as any)
    .select("id")
    .eq("employee_id", employeeId)
    .gte("clock_in_at", dayStart)
    .limit(1)
    .maybeSingle();
  // Si la consulta falla no se frena la venta por un dato que no se pudo confirmar.
  if (error || session) return;

  const desde = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: usaFichaje, error: errorUso } = await supabase
    .from("work_sessions" as any)
    .select("id")
    .eq("business_id", businessId)
    .gte("clock_in_at", desde)
    .limit(1)
    .maybeSingle();
  if (errorUso) return;
  if (!usaFichaje) {
    // El local no usa el fichaje: solo se exige a quien figura en el horario de hoy.
    if (!branchId) return;
    let scheduled = false;
    try {
      const list = await getScheduledProfessionalsForDate(businessId, branchId, today);
      scheduled = list.some((p) => p.employeeId === employeeId);
    } catch {
      return;
    }
    if (!scheduled) return;
  }

  const { data: emp } = await supabase
    .from("employees")
    .select("full_name")
    .eq("id", employeeId)
    .maybeSingle();
  const name = (emp as { full_name?: string | null } | null)?.full_name ?? "El profesional";
  throw new Error(
    `${name} todavía no fichó su jornada. Tiene que fichar la entrada para poder cobrar sus servicios.`,
  );
}
