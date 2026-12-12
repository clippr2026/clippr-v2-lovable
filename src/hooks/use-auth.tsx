import * as React from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, type Profile } from "@/integrations/supabase/client";
import { puestoDe, type Puesto } from "@/lib/puestos";
import { perfilVinculado } from "@/lib/perfil-vinculado";


export type PermKey =
  | "dashboard" | "agenda" | "caja" | "profesionales" | "clientes"
  | "configuracion" | "branding" | "horarios" | "equipo" | "servicios"
  | "catalogo" | "config_caja" | "senas" | "plan" | "asesor_ia";

const ALL_TRUE_PERMS: Record<PermKey, boolean> = {
  dashboard: true, agenda: true, caja: true, profesionales: true, clientes: true,
  configuracion: true, branding: true, horarios: true, equipo: true, servicios: true,
  catalogo: true, config_caja: true, senas: true, plan: true, asesor_ia: true,
};

export const ROLE_DEFAULTS: Record<string, Record<PermKey, boolean>> = {
  admin_general: { ...ALL_TRUE_PERMS },
  socio: { ...ALL_TRUE_PERMS, plan: false },
  admin_local: { ...ALL_TRUE_PERMS, plan: false, asesor_ia: false },
  recepcionista: {
    ...ALL_TRUE_PERMS, profesionales: false, configuracion: false,
    branding: false, horarios: false, equipo: false, servicios: false, catalogo: false,
    config_caja: false, senas: false, plan: false, asesor_ia: false,
  },
  profesional: {
    ...ALL_TRUE_PERMS, dashboard: false, agenda: false, caja: false, profesionales: true,
    clientes: false, configuracion: false, branding: false, horarios: false, equipo: false,
    servicios: false, catalogo: false, config_caja: false, senas: false, plan: false,
    asesor_ia: false,
  },
  owner: { ...ALL_TRUE_PERMS },
};

export function getPermissions(role: string | null | undefined, rolePermissions: Record<string, Record<string, boolean>> | null): Record<PermKey, boolean> {
  const key = role ?? "owner";
  const custom = rolePermissions?.[key];
  const defaults = ROLE_DEFAULTS[key] ?? ROLE_DEFAULTS.owner;
  return { ...defaults, ...(custom ?? {}) } as Record<PermKey, boolean>;
}

// El form de Configuración guarda permisos con sus propias claves. Acá las
// traducimos a las PermKey que usa el guard de rutas (usePermGuard).
const TEAM_PERM_MAP: Record<PermKey, string> = {
  dashboard: "dashboard",
  agenda: "agenda",
  caja: "caja_cobro",
  profesionales: "panel_profesionales",
  clientes: "clientes",
  configuracion: "configuracion",
  branding: "branding",
  horarios: "horarios",
  equipo: "equipo",
  servicios: "servicios",
  catalogo: "catalogo",
  config_caja: "caja",
  senas: "senas",
  plan: "plan_facturacion",
  asesor_ia: "asesor_ia",
};

const ALL_PERM_KEYS = Object.keys(TEAM_PERM_MAP) as PermKey[];

function mapTeamPermissions(perms: Record<string, boolean> | null | undefined): Record<PermKey, boolean> {
  const source = perms ?? {};
  return ALL_PERM_KEYS.reduce((acc, key) => {
    acc[key] = source[TEAM_PERM_MAP[key]] === true;
    return acc;
  }, {} as Record<PermKey, boolean>);
}

const ALL_FALSE_PERMS: Record<PermKey, boolean> = ALL_PERM_KEYS.reduce(
  (acc, key) => { acc[key] = false; return acc; },
  {} as Record<PermKey, boolean>,
);

// Estados de team_member que NO otorgan acceso (acceso revocado o inactivo).
// Un miembro en cualquiera de estos estados se trata como SIN negocio.
const REVOKED_STATUSES = new Set(["suspended", "deleted", "removed", "inactive", "blocked"]);

// Multi-sucursal (fundación) — un negocio siempre tiene al menos una fila
// acá (todo negocio existente quedó con una sucursal vía backfill —
// "Casa Central" si no tenía ninguna, ver 20261002060000 — y siempre
// exactamente una marcada is_principal, protegido con un índice único
// parcial en la base). branch_id en el resto de las tablas sigue siendo
// nullable/filtro de aplicación, nunca un límite de RLS nuevo (ver
// 20260930010000_branches_multi_sucursal.sql).
export type Branch = {
  id: string;
  business_id: string;
  name: string;
  address: string | null;
  is_active: boolean;
  is_principal: boolean;
  created_at: string;
};

function activeBranchStorageKey(businessId: string) {
  return `clippr_active_branch_${businessId}`;
}

type AuthState = {
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  // Puesto de trabajo de la persona (informativo; sale de su acceso al equipo).
  jobTitle: Puesto | null;
  businessId: string | null;
  signIn: (email: string, password: string, remember?: boolean) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  permissions: Record<PermKey, boolean>;
  rolePermissions: Record<string, Record<string, boolean>> | null;
  reloadRolePermissions: () => Promise<void>;
  // Sucursales del negocio actual + cuál está activa (persistida en
  // localStorage por business_id, para no mezclar selección si el mismo
  // usuario tiene acceso a más de un negocio). branches.length <= 1 es la
  // señal que usa <BranchSelector/> para mostrar texto fijo en vez de un
  // dropdown — nunca un desplegable innecesario con una sola sucursal.
  branches: Branch[];
  // true mientras branches todavía no resolvió (fetch inicial en curso, no
  // esperado por `loading` general — ver hydrate). Los consumidores que
  // necesitan distinguir "todavía no sé cuántas sucursales hay" de "ya sé
  // que hay cero" (ej. FichajeHoyCard) lo usan para no mostrar un estado
  // vacío de forma prematura durante ese instante.
  branchesLoading: boolean;
  activeBranchId: string | null;
  // Sucursal a la que quedó asignada la persona (socio, encargado, recepcionista): no puede cambiarla.
  // null = puede elegir cualquiera («todas las sucursales») o es el dueño.
  sucursalFija: string | null;
  setActiveBranchId: (id: string) => void;
  reloadBranches: () => Promise<void>;
};

const AuthCtx = React.createContext<AuthState | undefined>(undefined);

/**
 * Portado de resolveBusinessId() de app.js (líneas 6623-6697).
 * 1) busca profile by id → 2) busca business por owner_id/owner_email/user_id
 * → 3) si no existe, crea uno → 4) upsert profile con business_id.
 */
async function resolveBusinessId(user: User): Promise<{ businessId: string | null; profile: Profile; teamPermissions: Record<PermKey, boolean> | null; jobTitle?: Puesto | null }> {
  const uid = user.id;
  const email = user.email ?? null;

  // Las lecturas que no dependen una de otra salen todas juntas (antes eran 4 viajes seguidos a la base: perfil,
  // equipo por uid, equipo por correo y negocio). El resultado y las reglas son los mismos de siempre.
  // "*" para incluir el puesto (job_title) sin depender de que la columna ya exista.
  const TM_COLS_PRE = "*";
  const settle = async <T,>(p: PromiseLike<T>): Promise<T | null> => {
    try {
      return await p;
    } catch {
      return null;
    }
  };
  const [profRes, byUidRes, byEmailRes, ownerIdRes, ownerEmailRes, plataformaRes] = await Promise.all([
    settle(supabase.from("profiles").select("*").eq("id", uid).maybeSingle()),
    settle(supabase.from("team_members").select(TM_COLS_PRE).eq("auth_user_id", uid).maybeSingle()),
    email
      ? settle(supabase.from("team_members").select(TM_COLS_PRE).ilike("email", email).order("created_at", { ascending: true }).limit(1))
      : Promise.resolve(null),
    settle(supabase.from("businesses").select("id").eq("owner_id", uid).maybeSingle()),
    email ? settle(supabase.from("businesses").select("id").eq("owner_email", email).maybeSingle()) : Promise.resolve(null),
    // ¿Es la cuenta dueña de la plataforma Clippr? (si la función todavía no existe, no lo es)
    settle(supabase.rpc("es_dueno_clippr" as never)),
  ]);

  // La cuenta de la plataforma no tiene local: no se le crea ninguno ni se busca equipo.
  if ((plataformaRes?.data as unknown) === true) {
    return {
      businessId: null,
      profile: { id: uid, full_name: "Clippr", role: "plataforma", email, business_id: null, employee_id: null },
      teamPermissions: { ...ALL_FALSE_PERMS },
    };
  }

  let profile: Profile | null = (profRes?.data as Profile | null) ?? null;
  if (!profRes) console.warn("[AUTH] profile fetch: sin respuesta");

  // ¿Este usuario es un miembro del equipo invitado? Si lo es, hereda el negocio
  // del que lo invitó y NO debemos crearle un negocio nuevo.
  type TeamMemberRow = {
    id: string;
    email: string | null;
    role: string | null;
    permissions: Record<string, boolean> | null;
    status: string | null;
    business_id: string | null;
    full_name: string | null;
    professional_id: string | null;
    job_title?: string | null;
  };
  let teamMember: TeamMemberRow | null = null;
  try {
    // 1) Por auth_user_id (enlace ya realizado en un login anterior).
    const byUid = byUidRes?.data ?? null;
    teamMember = (byUid as TeamMemberRow | null) ?? null;

    // 2) Fallback por email. Cubre al invitado cuyo auth_user_id todavía no fue
    //    enlazado: aún no completó set-password, el RPC accept_team_invitation
    //    falló, o entró directo por la pantalla de login. Sin este fallback el
    //    usuario cae en la rama "crear negocio" y ve un negocio vacío fantasma.
    if (!teamMember && email) {
      const byEmail = (byEmailRes?.data ?? null) as unknown[] | null;
      const row = (byEmail?.[0] as TeamMemberRow | undefined) ?? null;
      if (row) {
        teamMember = row;
        const rowRevoked = REVOKED_STATUSES.has(String(row.status ?? "active").toLowerCase());
        // Self-heal idempotente SOLO si el acceso sigue vigente. Un acceso
        // revocado (eliminado/suspendido) NUNCA debe re-enlazarse a este auth uid.
        if (!rowRevoked) {
          try {
            await supabase.from("team_members").update({ auth_user_id: uid }).eq("id", row.id);
          } catch (e) {
            console.warn("[AUTH] team_member self-link:", (e as Error).message);
          }
        }
      }
    }

    // Quien inició sesión con este correo ya aceptó la invitación: si el acceso quedó en
    // "invitado" (por ejemplo, entró por "olvidé mi contraseña" o falló el aviso al crear la
    // contraseña), se marca "activo". La función solo cambia filas de este mismo correo y nunca
    // toca un acceso suspendido.
    if (teamMember && String(teamMember.status ?? "").toLowerCase() === "invited") {
      try {
        const { error: acceptErr } = await supabase.rpc("accept_team_invitation");
        if (acceptErr) console.warn("[AUTH] accept_team_invitation:", acceptErr.message);
        else teamMember = { ...teamMember, status: "active" };
      } catch (e) {
        console.warn("[AUTH] accept_team_invitation:", (e as Error).message);
      }
    }

    console.log(
      "[link] auth.uid:", uid,
      "| team_member:", teamMember
        ? JSON.stringify({ role: teamMember.role, status: teamMember.status, professional_id: teamMember.professional_id, business_id: teamMember.business_id })
        : null,
    );
  } catch (e) {
    console.warn("[AUTH] team_member fetch:", (e as Error).message);
  }

  // ── Resolución del negocio ────────────────────────────────────────────────
  // ¿El miembro está vigente? Un acceso revocado (eliminado/suspendido) no da
  // negocio aunque la fila tombstone siga existiendo.
  const memberActive =
    !!teamMember && !REVOKED_STATUSES.has(String(teamMember.status ?? "active").toLowerCase());

  // ¿El usuario es DUEÑO de un negocio? Independiente del profile/tombstone, para
  // que un dueño nunca quede bloqueado. Solo se busca si no es miembro activo.
  let ownedBizId: string | null = null;
  if (!memberActive) {
    // Mismo orden de prioridad de siempre: owner_id, luego owner_email, luego user_id.
    for (const r of [ownerIdRes, ownerEmailRes]) {
      const id = (r?.data as { id?: string } | null)?.id;
      if (!ownedBizId && id) ownedBizId = id;
    }
  }

  // Prioridad: miembro activo → su negocio; si no, dueño → su negocio; si no → null.
  // NUNCA usamos profile.business_id como fuente: eso es lo que "revivía" accesos
  // ya eliminados y los dejaba pegados a un negocio.
  let bizId: string | null = memberActive ? teamMember!.business_id : (ownedBizId ?? null);

  // Crear negocio SOLO para un dueño nuevo genuino: nunca fue invitado (no hay
  // fila en team_members, ni siquiera tombstone) y no posee negocio. Así un
  // acceso eliminado no genera un "negocio fantasma" al volver a entrar.
  // Las cuentas de profesional/embajador (alta desde /empezar) no son dueñas: el profesional recibe su negocio
  // cuando la barbería lo suma al equipo, y el embajador no tiene negocio.
  const accountType = (user.user_metadata as Record<string, unknown> | undefined)?.account_type;
  const sinNegocioPropio = accountType === "profesional" || accountType === "embajador";
  if (!bizId && !teamMember && !ownedBizId && !sinNegocioPropio) {
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const bizName =
      (meta.business_name as string | undefined) || email?.split("@")[0] || "Mi Negocio";
    let bizAddress: string | null = null;
    try {
      const { data, error } = await supabase
        .from("businesses")
        .insert({ name: bizName, owner_id: uid, owner_email: email })
        .select("id,address")
        .single();
      if (error) throw error;
      bizId = data.id;
      bizAddress = (data.address as string | null) ?? null;
    } catch {
      try {
        const { data } = await supabase
          .from("businesses")
          .insert({ name: bizName })
          .select("id,address")
          .single();
        bizId = data?.id ?? null;
        bizAddress = (data?.address as string | null) ?? null;
      } catch (e) {
        console.error("[AUTH] business create failed:", (e as Error).message);
      }
    }

    // Ningún negocio debe quedar nunca con 0 sucursales (ver también el
    // backfill genérico para los que ya existían, migración 20261002060000
    // — mismo nombre "Casa Central", misma regla de is_principal). El RLS
    // de branches/branch_settings exige profiles.business_id ya apuntando
    // a este negocio — se adelanta un upsert mínimo del profile (el
    // upsert completo de más abajo lo repite sin problema, es idempotente)
    // antes de poder crear la sucursal.
    if (bizId) {
      try {
        await supabase.from("profiles").upsert({ id: uid, business_id: bizId }, { onConflict: "id" });
        const { data: branchRow, error: branchError } = await supabase
          .from("branches" as any)
          .insert({
            business_id: bizId,
            name: "Casa Central",
            address: bizAddress,
            is_active: true,
            is_principal: true,
          })
          .select("id")
          .single();
        if (branchError) throw branchError;
        await supabase.from("branch_settings" as any).insert({
          business_id: bizId,
          branch_id: (branchRow as { id: string }).id,
          schedule: {},
        });
      } catch (e) {
        // Nunca bloquear el signup por esto — el negocio ya existe aunque
        // la sucursal falle; se puede crear a mano después desde
        // Configuración > Sucursales.
        console.warn("[AUTH] Casa Central al crear negocio:", (e as Error).message);
      }
    }
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const profileData: Profile = {
    id: uid,
    full_name:
      teamMember?.full_name ||
      profile?.full_name ||
      (meta.full_name as string | undefined) ||
      email?.split("@")[0] ||
      "Usuario",
    role: teamMember?.role || profile?.role || (meta.role as string | undefined) || "owner",
    email,
    business_id: bizId,
    employee_id: perfilVinculado(teamMember, memberActive, !!ownedBizId, profile?.employee_id ?? null),
  };

  // Permisos reales del usuario: si es team_member, salen de su fila.
  // Revocado/suspendido → sin permisos. Dueño (sin team_member) → null (defaults de rol).
  let teamPermissions: Record<PermKey, boolean> | null = null;
  if (teamMember) {
    teamPermissions = !memberActive
      ? { ...ALL_FALSE_PERMS }
      : mapTeamPermissions(teamMember.permissions);
  }

  // Persistimos el profile SIEMPRE (incluso con bizId null): así un acceso
  // revocado queda DESVINCULADO del negocio en la base (business_id = null) y no
  // "revive" en el próximo login.
  try {
    await supabase.from("profiles").upsert(profileData, { onConflict: "id" });
  } catch (e) {
    console.warn("[AUTH] profile upsert:", (e as Error).message);
  }

  return { businessId: bizId, profile: profileData, teamPermissions, jobTitle: memberActive ? puestoDe(teamMember) : null };
}

// Sucursal elegida, para las consultas que no son componentes (Clientes la manda a la base).
let sucursalActual: string | null = null;
export const sucursalActiva = () => sucursalActual;
// La sucursal elegida si es secundaria (tiene su propia configuración); null = la principal o sin sucursales.
let secundariaActual: string | null = null;
export const sucursalSecundariaActiva = () => secundariaActual;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [businessId, setBusinessId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [rolePermissions, setRolePermissions] = React.useState<Record<string, Record<string, boolean>> | null>(null);
  const [teamPermissions, setTeamPermissions] = React.useState<Record<PermKey, boolean> | null>(null);
  const [jobTitle, setJobTitle] = React.useState<Puesto | null>(null);
  const [branches, setBranches] = React.useState<Branch[]>([]);
  const [branchesLoading, setBranchesLoading] = React.useState(true);
  const [activeBranchId, setActiveBranchIdState] = React.useState<string | null>(null);
  sucursalActual = activeBranchId;
  secundariaActual = (() => {
    const b = branches.find((x) => x.id === activeBranchId);
    return b && !b.is_principal ? b.id : null;
  })();

  // Ref con la sesión actual, siempre al día (a diferencia del `session` de
  // useState, que quedaría "congelado" dentro del closure de
  // onAuthStateChange de abajo, ya que ese efecto se suscribe una sola vez).
  const sessionRef = React.useRef<Session | null>(null);
  React.useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const reloadRolePermissions = React.useCallback(async () => {
    if (!businessId) return;
    const { data } = await supabase
      .from("business_settings")
      .select("role_permissions")
      .eq("business_id", businessId)
      .maybeSingle();
    setRolePermissions((data?.role_permissions as Record<string, Record<string, boolean>> | null) ?? null);
  }, [businessId]);

  React.useEffect(() => {
    const handler = () => { void reloadRolePermissions(); };
    window.addEventListener("clippr:role-permissions-updated", handler);
    return () => window.removeEventListener("clippr:role-permissions-updated", handler);
  }, [reloadRolePermissions]);

  // Sucursales del negocio actual. Se resuelve la activa acá mismo (no en
  // cada consumidor): localStorage si todavía es una sucursal válida de
  // ESTE negocio; si no, la principal (is_principal); si por algún motivo
  // ninguna está marcada principal todavía, la primera de la lista — así
  // un negocio con al menos una sucursal nunca queda con activeBranchId
  // en null.
  // Al volver a la app o renovarse la sesión se vuelven a leer en silencio: «cargando» solo la primera vez,
  // para que las pantallas que dependen de las sucursales (Configuración → Sucursales) no se recarguen solas.
  const sucursalesCargadasRef = React.useRef(false);
  // Negocio cuyas sucursales ya están cargadas en esta pestaña.
  const sucursalesDeRef = React.useRef<string | null>(null);
  const loadBranches = React.useCallback(async (bizId: string | null) => {
    if (!sucursalesCargadasRef.current) setBranchesLoading(true);
    // Recarga en silencio (volver a la app, renovar la sesión) de un negocio ya cargado en esta pestaña.
    const recarga = sucursalesCargadasRef.current && !!bizId && sucursalesDeRef.current === bizId;
    if (!bizId) {
      setBranches([]);
      setActiveBranchIdState(null);
      setBranchesLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("branches" as any)
      .select("id,business_id,name,address,is_active,is_principal,created_at")
      .eq("business_id", bizId)
      .order("created_at", { ascending: true });
    if (error) {
      // Tabla puede no existir todavía en algún ambiente (ej. producción
      // antes de correr la migración) — nunca romper el login por esto.
      console.warn("[AUTH] branches fetch:", error.message);
      // En una recarga silenciosa, una falla no cambia nada: si se vaciara la sucursal activa, la pestaña
      // pasaría a trabajar como la principal sin que nadie lo elija.
      if (recarga) return;
      setBranches([]);
      setActiveBranchIdState(null);
      setBranchesLoading(false);
      return;
    }
    const rows = (data ?? []) as Branch[];
    setBranches(rows);
    const saved = localStorage.getItem(activeBranchStorageKey(bizId));
    const stillValid = saved && rows.some((b) => b.id === saved);
    const principal = rows.find((b) => b.is_principal);
    // La sucursal elegida en esta pestaña se mantiene al recargar en silencio: lo guardado en el navegador
    // puede haberlo cambiado otra pestaña, y una pestaña nunca debe pasar sola a otra sucursal.
    setActiveBranchIdState((actual) =>
      recarga && actual && rows.some((b) => b.id === actual)
        ? actual
        : stillValid ? saved : (principal?.id ?? rows[0]?.id ?? null),
    );
    sucursalesCargadasRef.current = true;
    sucursalesDeRef.current = bizId;
    setBranchesLoading(false);
  }, []);

  const reloadBranches = React.useCallback(async () => {
    await loadBranches(businessId);
  }, [loadBranches, businessId]);

  // Acceso por sucursal: la base (RLS) ya entrega solo las sucursales asignadas a la persona; el propietario ve todas.
  // Quien tiene una sola sucursal queda fijo en ella; quien tiene varias elige entre las suyas.
  // Su ficha de profesional (employees.branch_id) solo decide con cuál empieza si no eligió antes.
  // Una persona (p. ej. el propietario) puede tener un perfil profesional en cada sucursal: «Mi panel», agenda propia y
  // demás usan el perfil de la sucursal activa. Con un solo perfil (lo normal) no cambia nada.
  const [empleadosPropios, setEmpleadosPropios] = React.useState<Array<{ id: string; branch_id: string | null }>>([]);
  const empleadoVinculado = profile?.employee_id ?? null;
  const uidPerfil = profile?.id ?? null;
  React.useEffect(() => {
    if (!businessId || !uidPerfil) {
      setEmpleadosPropios([]);
      return;
    }
    let cancelled = false;
    const filtro = empleadoVinculado ? `user_id.eq.${uidPerfil},id.eq.${empleadoVinculado}` : `user_id.eq.${uidPerfil}`;
    supabase
      .from("employees" as any)
      .select("id,branch_id")
      .eq("business_id", businessId)
      .or(filtro)
      .then(({ data }) => {
        if (!cancelled) setEmpleadosPropios(((data as unknown as Array<{ id: string; branch_id: string | null }> | null) ?? []));
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, uidPerfil, empleadoVinculado]);
  const profileEfectivo = React.useMemo(() => {
    if (!profile || empleadosPropios.length < 2 || !activeBranchId) return profile;
    const deLaSucursal = empleadosPropios.find((e) => e.branch_id === activeBranchId);
    return deLaSucursal && deLaSucursal.id !== profile.employee_id ? { ...profile, employee_id: deLaSucursal.id } : profile;
  }, [profile, empleadosPropios, activeBranchId]);

  const rolPropietario = profile?.role === "owner" || profile?.role === "admin_general";
  const sucursalFija: string | null = !rolPropietario && branches.length === 1 ? branches[0].id : null;
  const isProfessionalRole = profile?.role === "profesional";

  const setActiveBranchId = React.useCallback((id: string) => {
    if (!branches.some((b) => b.id === id)) return;
    setActiveBranchIdState(id);
    if (businessId) localStorage.setItem(activeBranchStorageKey(businessId), id);
  }, [businessId, branches]);

  const professionalEmployeeId = profileEfectivo?.employee_id ?? null;
  React.useEffect(() => {
    if (!isProfessionalRole || !professionalEmployeeId || branches.length === 0 || !businessId) return;
    const saved = localStorage.getItem(activeBranchStorageKey(businessId));
    if (saved && branches.some((b) => b.id === saved)) return;
    let cancelled = false;
    supabase
      .from("employees" as any)
      .select("branch_id")
      .eq("id", professionalEmployeeId)
      .maybeSingle()
      .then(({ data }) => {
        const own = (data as any)?.branch_id as string | null | undefined;
        if (!cancelled && own && branches.some((b) => b.id === own)) setActiveBranchIdState(own);
      });
    return () => {
      cancelled = true;
    };
  }, [isProfessionalRole, professionalEmployeeId, branches, businessId]);

  // Cuando se vincula o desvincula el usuario actual de un perfil de barbero (Equipo →
  // "Atiendo clientes"), se vuelve a leer su perfil para que el menú y el panel se actualicen al
  // instante, sin recargar la página.
  React.useEffect(() => {
    const handler = async () => {
      const s = sessionRef.current;
      if (!s?.user) return;
      try {
        const { profile: prof, teamPermissions: tp, jobTitle: puesto } = await resolveBusinessId(s.user);
        setJobTitle(puesto ?? null);
        setProfile(prof);
        setTeamPermissions(tp);
      } catch (e) {
        console.warn("[AUTH] refresh de vínculo:", (e as Error).message);
      }
    };
    window.addEventListener("clippr:profile-link-updated", handler);
    return () => window.removeEventListener("clippr:profile-link-updated", handler);
  }, []);

  // Usuario cuyo perfil ya se resolvió.
  const perfilDeRef = React.useRef<string | null>(null);

  const hydrate = React.useCallback(async (s: Session | null) => {
    // Al entrar con otra cuenta se vuelve a "cargando" hasta conocer su perfil: si no, el ingreso
    // redirige antes de saber quién es y se ve por un instante la pantalla equivocada.
    if (s?.user && s.user.id !== perfilDeRef.current) setLoading(true);
    setSession(s);
    if (s?.user) {
      try {
        const { businessId: biz, profile: prof, teamPermissions: tp, jobTitle: puesto } = await resolveBusinessId(s.user);
        setJobTitle(puesto ?? null);
        setBusinessId(biz);
        setProfile(prof);
        setTeamPermissions(tp);
        // Load role_permissions from business_settings
        if (biz) {
          supabase.from("business_settings").select("role_permissions").eq("business_id", biz).maybeSingle()
            .then(({ data }) => { if (data?.role_permissions) setRolePermissions(data.role_permissions as Record<string,Record<string,boolean>>); });
        }
        void loadBranches(biz);
        perfilDeRef.current = s.user.id;
      } catch (e) {
        console.error("[AUTH] hydrate:", (e as Error).message);
      }
    } else {
      perfilDeRef.current = null;
      setBusinessId(null);
      setProfile(null);
      setRolePermissions(null);
      setTeamPermissions(null);
      setBranches([]);
      sucursalesCargadasRef.current = false;
      sucursalesDeRef.current = null;
      setActiveBranchIdState(null);
      setBranchesLoading(false);
    }
    setLoading(false);
  }, [loadBranches]);

  React.useEffect(() => {
    let mounted = true;

    async function init() {
      // 1. Intentar sesión activa de Supabase
      const { data } = await supabase.auth.getSession();

      if (data.session) {
        // La cuenta puede haberse eliminado (por ejemplo, al desvincularse sin perfil profesional) mientras la sesión
        // seguía guardada en este dispositivo: se comprueba con el servidor y, si ya no existe, se limpia todo.
        const { error: errCuenta } = await supabase.auth.getUser();
        if (errCuenta && /does not exist|user_not_found|invalid jwt|403|401/i.test(`${errCuenta.message} ${(errCuenta as { status?: number }).status ?? ""} ${(errCuenta as { code?: string }).code ?? ""}`)) {
          localStorage.removeItem("clippr_remember_login");
          localStorage.removeItem("clippr_remember_email");
          localStorage.removeItem("clippr_refresh_token");
          await supabase.auth.signOut({ scope: "local" });
          if (mounted) hydrate(null);
          return;
        }
        if (mounted) hydrate(data.session);
        return;
      }

      // 2. Si no hay sesión activa pero el usuario marcó "Recordarme",
      //    intentar renovar con el refresh token guardado
      const savedRefreshToken = localStorage.getItem("clippr_refresh_token");
      const rememberActive = localStorage.getItem("clippr_remember_login") === "1";

      if (rememberActive && savedRefreshToken) {
        try {
          const { data: refreshData, error } = await supabase.auth.refreshSession({
            refresh_token: savedRefreshToken,
          });
          if (!error && refreshData.session) {
            // Actualizar el refresh token guardado
            localStorage.setItem("clippr_refresh_token", refreshData.session.refresh_token ?? "");
            if (mounted) hydrate(refreshData.session);
            return;
          }
        } catch {
          // Refresh token inválido, limpiar
          localStorage.removeItem("clippr_refresh_token");
          localStorage.removeItem("clippr_remember_login");
          localStorage.removeItem("clippr_remember_email");
        }
      }

      if (mounted) hydrate(null);
    }

    void init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!mounted) return;
      if (event === "SIGNED_OUT") {
        perfilDeRef.current = null;
        setRolePermissions(null);
        setSession(null);
        setProfile(null);
        setBusinessId(null);
        setTeamPermissions(null);
        setBranches([]);
        sucursalesCargadasRef.current = false;
        setActiveBranchIdState(null);
        setBranchesLoading(false);
        setLoading(false);
        return;
      }
      // Actualizar refresh token guardado cuando Supabase lo renueva automáticamente
      if (s?.refresh_token && localStorage.getItem("clippr_remember_login") === "1") {
        localStorage.setItem("clippr_refresh_token", s.refresh_token);
      }

      // Supabase dispara TOKEN_REFRESHED/SIGNED_IN cada vez que la pestaña
      // vuelve a primer plano en mobile (autoRefreshToken revisa la sesión al
      // recuperar visibilidad — típico al bloquear/desbloquear el teléfono o
      // cambiar de app y volver). Si ya teníamos hidratado a este MISMO
      // usuario, no hace falta repetir todo resolveBusinessId (varias
      // consultas a Supabase) ni reemplazar businessId/profile por objetos
      // nuevos: eso disparaba un refetch en cascada en Dashboard/Agenda/Caja
      // cada vez que se volvía a la app, sintiéndose como una recarga
      // involuntaria. Alcanza con refrescar la sesión (por el token nuevo).
      if (s?.user && s.user.id === sessionRef.current?.user?.id) {
        setSession(s);
        return;
      }

      hydrate(s);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [hydrate]);

  // Rol y permisos con los que está funcionando la app (para notar un cambio hecho por el negocio).
  const accesoRef = React.useRef<{ miembro: boolean; firma: string }>({ miembro: false, firma: "" });
  accesoRef.current = {
    miembro: teamPermissions !== null,
    firma: JSON.stringify([profile?.role ?? null, jobTitle ?? null, teamPermissions]),
  };

  // Si el negocio le quita el acceso (o se desvincula en otro dispositivo) mientras tiene la sesión abierta,
  // se vuelve a resolver su cuenta: pierde los permisos de ese negocio sin esperar a cerrar sesión.
  React.useEffect(() => {
    if (!session || !businessId) return;
    const revisar = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await (supabase as unknown as { rpc: (n: string) => PromiseLike<{ data: { tiene_negocio?: boolean } | null; error: unknown }> }).rpc("mi_cuenta_estado");
      if (!error && data && data.tiene_negocio === false && sessionRef.current) {
        await hydrate(sessionRef.current);
        return;
      }
      // Rol o permisos cambiados por el negocio: se aplican sin cerrar sesión.
      const uid = sessionRef.current?.user?.id;
      if (!uid || !accesoRef.current.miembro) return;
      const { data: fila } = await supabase
        .from("team_members")
        .select("role,job_title,status,permissions")
        .eq("auth_user_id", uid)
        .eq("business_id", businessId)
        .maybeSingle();
      if (!fila) return;
      const firma = JSON.stringify([fila.role, puestoDe(fila as Parameters<typeof puestoDe>[0]) ?? null, mapTeamPermissions(fila.permissions)]);
      if (firma !== accesoRef.current.firma && sessionRef.current) await hydrate(sessionRef.current);
    };
    const reloj = window.setInterval(() => void revisar(), 30_000);
    document.addEventListener("visibilitychange", revisar);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", revisar);
    };
  }, [session, businessId, hydrate]);

  const signIn = React.useCallback(async (email: string, password: string, remember = false) => {
    const cleanEmail = email.trim();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (!error && data.session) {
      if (remember) {
        localStorage.setItem("clippr_remember_login", "1");
        localStorage.setItem("clippr_remember_email", cleanEmail);
        // Guardar refresh token para restaurar sesión aunque el browser se cierre
        localStorage.setItem("clippr_refresh_token", data.session.refresh_token ?? "");
      } else {
        localStorage.removeItem("clippr_remember_login");
        localStorage.removeItem("clippr_remember_email");
        localStorage.removeItem("clippr_refresh_token");
      }

      await hydrate(data.session);
    }

    const msg = error?.message ?? null;
    const traducido = !msg ? null
      : /invalid login credentials/i.test(msg) ? "Correo o contraseña incorrectos."
      : /email not confirmed/i.test(msg) ? "Todavía no confirmaste tu correo. Revisá tu bandeja de entrada."
      : /too many requests|rate limit/i.test(msg) ? "Demasiados intentos. Esperá unos minutos y probá de nuevo."
      : msg;
    return { error: traducido };
  }, [hydrate]);

  const signOut = React.useCallback(async () => {
    localStorage.removeItem("clippr_remember_login");
    localStorage.removeItem("clippr_remember_email");
    localStorage.removeItem("clippr_refresh_token");
    await supabase.auth.signOut();
  }, []);

  const permissions = React.useMemo(
    // Si el usuario es un team_member, sus permisos reales mandan.
    // Si no (dueño), se usan los defaults por rol.
    // "Profesionales" no depende del rol: lo tiene quien está vinculado a un perfil de barbero.
    () => ({
      ...(teamPermissions ?? getPermissions(profile?.role, rolePermissions)),
      profesionales: Boolean(profile?.employee_id),
    }),
    [teamPermissions, profile?.role, profile?.employee_id, rolePermissions]
  );

  const value: AuthState = {
    loading,
    session,
    user: session?.user ?? null,
    profile: profileEfectivo,
    jobTitle,
    businessId,
    signIn,
    signOut,
    permissions,
    rolePermissions,
    reloadRolePermissions,
    branches,
    branchesLoading,
    activeBranchId,
    sucursalFija,
    setActiveBranchId,
    reloadBranches,
  };

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
