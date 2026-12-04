import * as React from "react";
import {
  Building2,
  Plus,
  Loader2,
  ScanLine,
  Crown,
  Archive,
  ArchiveRestore,
  Trash2,
  Pencil,
  X,
  Check,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, type Branch } from "@/hooks/use-auth";
import { SectionCard, Field, inputCls, reportSaveStatus, ConfirmDialog, Toggle } from "@/components/settings/shared";
import { SucursalUbicacion } from "@/components/settings/sucursal-ubicacion-card";
import { getHiddenPublicBranchIds, setBranchPublicVisible } from "@/lib/public-branches";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { avisarIdentidad, cambiarConfig, leerConfig } from "@/lib/config-sucursal";
import { processImage } from "@/components/settings/shared";

// Tablas con datos operativos reales de una sucursal — si cualquiera tiene
// filas con este branch_id, "Eliminar definitivamente" queda bloqueado y
// se sugiere Archivar. Esto es solo para dar un mensaje claro ANTES de
// intentar el borrado — la base igual lo protege de fondo (branch_id en
// todas estas tablas, y alguna más, referencia branches(id) sin ON DELETE
// CASCADE/SET NULL), así que aunque algo se escape acá el borrado real
// falla igual y se atrapa en confirmDelete.
const HISTORIAL_TABLES = [
  { table: "appointments", label: "turnos" },
  { table: "payments", label: "pagos" },
  { table: "expenses", label: "gastos" },
  { table: "clients", label: "clientes" },
  { table: "work_sessions", label: "fichajes" },
  { table: "cash_sessions", label: "sesiones de caja" },
  { table: "employees", label: "profesionales" },
  { table: "price_catalog", label: "servicios/productos" },
] as const;

async function findBranchHistorial(branchId: string): Promise<string | null> {
  for (const { table, label } of HISTORIAL_TABLES) {
    const { count, error } = await supabase
      .from(table as any)
      .select("id", { count: "exact", head: true })
      .eq("branch_id", branchId);
    if (!error && (count ?? 0) > 0) return label;
  }
  return null;
}

// "Sucursal 1", "Sucursal 2"... — el primer número que todavía no esté en
// uso (comparación sin mayúsculas/espacios), para nunca sugerir un nombre
// duplicado. Siempre editable libremente antes de guardar.
function suggestBranchName(branches: Branch[]): string {
  const existing = new Set(branches.map((b) => b.name.trim().toLowerCase()));
  let n = 1;
  while (existing.has(`sucursal ${n}`)) n++;
  return `Sucursal ${n}`;
}

export function SucursalesSection() {
  const { businessId, branches, branchesLoading, reloadBranches } = useAuth();

  const [addOpen, setAddOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  // Sucursales ocultas en la página pública (siguen activas en la app).
  const [hiddenPublic, setHiddenPublic] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (!businessId) return;
    getHiddenPublicBranchIds(businessId).then(setHiddenPublic).catch(() => {});
  }, [businessId]);
  async function togglePublicVisible(branchId: string, visible: boolean) {
    if (!businessId) return;
    const previous = hiddenPublic;
    setHiddenPublic(visible ? previous.filter((id) => id !== branchId) : [...previous, branchId]);
    try {
      await setBranchPublicVisible(businessId, branchId, visible);
      toast.success(visible ? "Se muestra en la página pública" : "Se oculta de la página pública");
    } catch {
      setHiddenPublic(previous);
      toast.error("No se pudo guardar. Probá de nuevo.");
    }
  }

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editAddress, setEditAddress] = React.useState("");
  // Punto encontrado por la dirección (o pegado), se guarda junto con Guardar.
  const [pendingLoc, setPendingLoc] = React.useState<{ lat: number; lng: number } | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);
  // Identidad comercial de la sucursal que se edita (solo secundarias: la principal es la del negocio).
  const [identidad, setIdentidad] = React.useState<BorradorIdentidad | null>(null);
  const [principal, setPrincipal] = React.useState<{ name: string; logo: string | null } | null>(null);
  React.useEffect(() => {
    if (!businessId) return;
    void supabase
      .from("businesses")
      .select("name,avatar_url,logo_url")
      .eq("id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const d = data as { name?: string | null; avatar_url?: string | null; logo_url?: string | null } | null;
        setPrincipal({ name: d?.name?.trim() || "Mi negocio", logo: d?.avatar_url || d?.logo_url || null });
      });
  }, [businessId]);

  // Loading por-fila de Hacer principal/Archivar/Eliminar — nunca más de
  // una acción a la vez por sucursal.
  const [actionId, setActionId] = React.useState<string | null>(null);
  const [checkingDeleteId, setCheckingDeleteId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<Branch | null>(null);

  const activeCount = branches.filter((b) => b.is_active).length;
  const activeBranches = branches.filter((b) => b.is_active);
  const archivedBranches = branches.filter((b) => !b.is_active);

  function openAdd() {
    setName(suggestBranchName(branches));
    setAddress("");
    setAddOpen(true);
  }

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed || !businessId) return;
    setCreating(true);
    const { error } = await supabase
      .from("branches" as any)
      .insert({
        business_id: businessId,
        name: trimmed,
        address: address.trim() || null,
      } as any);
    setCreating(false);
    if (error) {
      toast.error("No se pudo crear la sucursal");
      return;
    }
    setName("");
    setAddress("");
    setAddOpen(false);
    reportSaveStatus("saved");
    await reloadBranches();
  }

  function startEdit(b: Branch) {
    setPendingLoc(null);
    setEditingId(b.id);
    setEditName(b.name);
    setEditAddress(b.address ?? "");
    setIdentidad(null);
    if (businessId && !b.is_principal) {
      void leerConfig(businessId, b.id).then(({ schedule }) => {
        const br = (schedule._branding ?? {}) as Record<string, unknown>;
        const t = (k: string) => (typeof br[k] === "string" ? (br[k] as string) : "");
        setIdentidad({
          usaNombre: br.usa_nombre_principal !== false,
          nombre: t("name"),
          usaLogo: br.usa_logo_principal !== false,
          logo: t("avatar_url") || t("logo_url") || null,
          portada: t("cover_url") || null,
        });
      });
    }
  }

  async function saveEdit(id: string) {
    const trimmed = editName.trim();
    if (!trimmed) {
      toast.error("El nombre no puede quedar vacío");
      return;
    }
    setSavingEdit(true);
    const { error } = await supabase
      .from("branches" as any)
      .update({
        name: trimmed,
        address: editAddress.trim() || null,
        ...(pendingLoc ? { latitude: pendingLoc.lat, longitude: pendingLoc.lng } : {}),
      } as any)
      .eq("id", id);
    if (error) {
      setSavingEdit(false);
      toast.error("No se pudo guardar los cambios");
      return;
    }
    // Identidad comercial: solo en la configuración propia de esta sucursal (no toca las demás).
    if (identidad && businessId) {
      if (!identidad.usaNombre && !identidad.nombre.trim()) {
        setSavingEdit(false);
        toast.error("Escribí el nombre comercial o usá el del negocio principal");
        return;
      }
      const r = await cambiarConfig(businessId, id, (sch) => ({
        ...sch,
        _branding: {
          ...((sch._branding ?? {}) as Record<string, unknown>),
          usa_nombre_principal: identidad.usaNombre,
          usa_logo_principal: identidad.usaLogo,
          name: identidad.nombre.trim(),
          avatar_url: identidad.logo ?? "",
          cover_url: identidad.portada ?? "",
        },
      }));
      if (r.error) {
        setSavingEdit(false);
        toast.error("No se pudo guardar la identidad comercial");
        return;
      }
      avisarIdentidad();
    }
    setSavingEdit(false);
    setEditingId(null);
    setPendingLoc(null);
    reportSaveStatus("saved");
    await reloadBranches();
  }

  // Dos updates secuenciales (no una transacción), pero cada uno es válido
  // por sí solo contra el índice único parcial (nunca hay un instante con
  // dos is_principal=true) — si el segundo paso fallara, como mucho queda
  // momentáneamente sin principal, nunca con dos.
  async function handleMakePrincipal(b: Branch) {
    const current = branches.find((x) => x.is_principal);
    setActionId(b.id);
    try {
      if (current && current.id !== b.id) {
        const { error: unsetError } = await supabase
          .from("branches" as any)
          .update({ is_principal: false } as any)
          .eq("id", current.id);
        if (unsetError) throw unsetError;
      }
      const { error: setError } = await supabase
        .from("branches" as any)
        .update({ is_principal: true } as any)
        .eq("id", b.id);
      if (setError) throw setError;
      toast.success(`${b.name} ahora es la sucursal principal`);
      await reloadBranches();
    } catch {
      toast.error("No se pudo cambiar la sucursal principal");
    } finally {
      setActionId(null);
    }
  }

  async function handleArchive(b: Branch) {
    if (b.is_principal) {
      toast.error("Es la sucursal principal — marcá otra como principal antes de archivarla.");
      return;
    }
    if (b.is_active && activeCount <= 1) {
      toast.error("Debe quedar al menos una sucursal activa.");
      return;
    }
    setActionId(b.id);
    const { error } = await supabase
      .from("branches" as any)
      .update({ is_active: !b.is_active } as any)
      .eq("id", b.id);
    setActionId(null);
    if (error) {
      toast.error("No se pudo actualizar la sucursal");
      return;
    }
    reportSaveStatus("saved");
    await reloadBranches();
  }

  async function openDeleteCheck(b: Branch) {
    setCheckingDeleteId(b.id);
    const found = await findBranchHistorial(b.id);
    setCheckingDeleteId(null);
    if (found) {
      toast.error(`Esta sucursal tiene ${found} asociados — no se puede eliminar. Usá Archivar.`);
      return;
    }
    setDeleteTarget(b);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setActionId(deleteTarget.id);
    const { error } = await supabase.from("branches" as any).delete().eq("id", deleteTarget.id);
    setActionId(null);
    setDeleteTarget(null);
    if (error) {
      toast.error("Esta sucursal todavía tiene datos asociados — no se puede eliminar. Usá Archivar.");
      return;
    }
    toast.success("Sucursal eliminada");
    await reloadBranches();
  }

  const actionBtn =
    "inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-medium text-muted-foreground ring-1 ring-white/10 transition hover:text-foreground hover:bg-white/10 disabled:opacity-50";

  function renderBranch(b: Branch) {
    return (
      <div key={b.id} className="rounded-xl bg-white/[0.03] px-3 py-2.5 ring-1 ring-white/5">
        {editingId === b.id ? (
          <div className="space-y-3">
            <input
              className={inputCls}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Nombre de la sucursal"
              aria-label="Nombre de la sucursal"
              autoFocus
            />
            <input
              className={inputCls}
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              placeholder="Dirección (opcional)"
            />

            {b.is_principal ? (
              <div className="border-t border-white/[0.07] pt-3">
                <div className="text-sm font-semibold">Identidad comercial</div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  La sucursal principal usa el nombre, el logo y la portada del negocio. Se cambian en Configuración → Página pública.
                </p>
              </div>
            ) : identidad && businessId ? (
              <IdentidadComercial
                businessId={businessId}
                branchId={b.id}
                principal={principal}
                valor={identidad}
                onChange={setIdentidad}
              />
            ) : (
              <div className="flex items-center gap-2 border-t border-white/[0.07] pt-3 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Cargando identidad comercial…
              </div>
            )}

            {b.is_active && (
              <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Mostrar en la página pública</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    Apagado, sigue activa en la app pero no aparece para quienes sacan turno.
                  </div>
                </div>
                <Toggle on={!hiddenPublic.includes(b.id)} onChange={(v) => togglePublicVisible(b.id, v)} />
              </div>
            )}

            {b.is_active && (
              <div className="border-t border-white/[0.07] pt-3">
                <SucursalUbicacion
                  branchId={b.id}
                  branchName={b.name}
                  address={editAddress}
                  savedAddress={b.address}
                  onPendingChange={setPendingLoc}
                />
              </div>
            )}

            <div className="space-y-2 border-t border-white/[0.07] pt-3">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/40">
                Otras acciones
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!b.is_principal && b.is_active && (
                  <button
                    type="button"
                    onClick={async () => {
                      await handleMakePrincipal(b);
                      setEditingId(null);
                    }}
                    disabled={actionId === b.id}
                    className={actionBtn}
                  >
                    {actionId === b.id ? <Loader2 className="size-3.5 animate-spin" /> : <Crown className="size-3.5" />}
                    Hacer principal
                  </button>
                )}
                {!b.is_principal && (
                  <button
                    type="button"
                    onClick={async () => {
                      await handleArchive(b);
                      setEditingId(null);
                    }}
                    disabled={actionId === b.id}
                    className={actionBtn}
                  >
                    {actionId === b.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : b.is_active ? (
                      <Archive className="size-3.5" />
                    ) : (
                      <ArchiveRestore className="size-3.5" />
                    )}
                    {b.is_active ? "Archivar" : "Reactivar"}
                  </button>
                )}
                {/* Eliminar definitivamente solo se ofrece ya archivada — Archivar
                    es siempre el primer paso para una sucursal con historial;
                    ver findBranchHistorial. */}
                {!b.is_principal && !b.is_active && (
                  <button
                    type="button"
                    onClick={() => openDeleteCheck(b)}
                    disabled={checkingDeleteId === b.id || actionId === b.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/25 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    {checkingDeleteId === b.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="size-3.5" />
                    )}
                    Eliminar
                  </button>
                )}
                {b.is_principal && (
                  <p className="text-xs text-muted-foreground">
                    Es la sucursal principal. Para archivarla, marcá primero otra como principal.
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 border-t border-white/[0.07] pt-3">
              <button
                type="button"
                onClick={() => saveEdit(b.id)}
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-400 to-violet-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingEdit ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                Guardar
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-medium text-muted-foreground ring-1 ring-white/10"
              >
                <X className="size-3.5" /> Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Building2 className="size-4 shrink-0 text-muted-foreground/70" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground truncate">{b.name}</span>
                  {b.is_principal && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-400/25">
                      <Crown className="size-3" /> Principal
                    </span>
                  )}
                </div>
                {b.address && <div className="text-xs text-muted-foreground truncate">{b.address}</div>}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {/* El kiosco de fichaje todavía no se ofrece en producción: solo en desarrollo. */}
              {import.meta.env.DEV && (
                <Link
                  to="/fichaje-kiosco/$branchId"
                  params={{ branchId: b.id }}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-medium text-muted-foreground ring-1 ring-white/10 transition hover:text-foreground hover:bg-white/10"
                >
                  <ScanLine className="size-3.5" />
                  Kiosco
                </Link>
              )}
              <button
                type="button"
                onClick={() => startEdit(b)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-medium text-muted-foreground ring-1 ring-white/10 transition hover:text-foreground hover:bg-white/10"
              >
                <Pencil className="size-3.5" /> Editar
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SectionCard label="Sucursales">
        {branchesLoading ? (
          <div className="text-sm text-muted-foreground">Cargando…</div>
        ) : branches.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            Todavía no hay sucursales cargadas.
          </div>
        ) : (
          <div className="space-y-2">{activeBranches.map(renderBranch)}</div>
        )}
      </SectionCard>

      {archivedBranches.length > 0 && (
        <SectionCard label="Archivadas">
          <div className="space-y-2">{archivedBranches.map(renderBranch)}</div>
        </SectionCard>
      )}

      {addOpen ? (
        <SectionCard label="Agregar sucursal">
          <div className="space-y-3">
            <Field label="Nombre">
              <input
                className={inputCls}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Sucursal Palermo"
                autoFocus
              />
            </Field>
            <Field label="Dirección (opcional)">
              <input
                className={inputCls}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Ej. Av. Santa Fe 1234"
              />
            </Field>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreate}
                disabled={!name.trim() || creating}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-40"
              >
                {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Agregar sucursal
              </button>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-xl bg-white/5 px-4 py-2.5 text-sm text-muted-foreground ring-1 ring-white/10"
              >
                Cancelar
              </button>
            </div>
          </div>
        </SectionCard>
      ) : (
        <button
          type="button"
          onClick={openAdd}
          className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2.5 text-sm font-semibold text-foreground ring-1 ring-white/10 transition hover:bg-white/10"
        >
          <Plus className="size-4" /> Agregar sucursal
        </button>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`¿Eliminar "${deleteTarget?.name ?? ""}" definitivamente?`}
        message="Esta acción no se puede deshacer. La sucursal no tiene turnos, pagos, clientes ni otros datos asociados."
        confirmLabel="Eliminar definitivamente"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

type BorradorIdentidad = { usaNombre: boolean; nombre: string; usaLogo: boolean; logo: string | null; portada: string | null };

/**
 * Editar sucursal → Identidad comercial: nombre comercial y logo (del negocio principal o propios) y portada
 * propia. Las imágenes se suben al elegirlas; todo se guarda con «Guardar».
 */
function IdentidadComercial({
  businessId,
  branchId,
  principal,
  valor,
  onChange,
}: {
  businessId: string;
  branchId: string;
  principal: { name: string; logo: string | null } | null;
  valor: BorradorIdentidad;
  onChange: (v: BorradorIdentidad) => void;
}) {
  const [subiendo, setSubiendo] = React.useState<"logo" | "portada" | null>(null);
  async function subir(file: File | null, tipo: "logo" | "portada") {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Elegí una imagen JPG, PNG o WEBP");
    setSubiendo(tipo);
    try {
      const { blob, ext, type } = tipo === "logo" ? await processImage(file, 512, 512, 0.8) : await processImage(file, 2000, 1400, 0.8);
      const path = `${businessId}/${branchId}/${tipo === "logo" ? "profile" : "cover"}.${ext}`;
      const { error } = await supabase.storage.from("business-assets").upload(path, blob, { upsert: true, contentType: type });
      if (error) throw new Error(error.message);
      const url = `${supabase.storage.from("business-assets").getPublicUrl(path).data.publicUrl}?v=${Date.now()}`;
      onChange(tipo === "logo" ? { ...valor, logo: url } : { ...valor, portada: url });
    } catch (e) {
      toast.error("No se pudo subir la imagen: " + (e as Error).message);
    } finally {
      setSubiendo(null);
    }
  }
  const logoVisible = valor.usaLogo ? principal?.logo ?? null : valor.logo;
  const boton = "inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/10";
  return (
    <div className="space-y-3 border-t border-white/[0.07] pt-3">
      <div className="text-sm font-semibold">Identidad comercial</div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm">Usar nombre del negocio principal</div>
            <div className="text-xs text-muted-foreground">{principal?.name ?? ""}</div>
          </div>
          <Toggle on={valor.usaNombre} onChange={(v) => onChange({ ...valor, usaNombre: v })} />
        </div>
        {!valor.usaNombre && (
          <input
            className={inputCls}
            value={valor.nombre}
            onChange={(e) => onChange({ ...valor, nombre: e.target.value })}
            placeholder="Nombre comercial"
            aria-label="Nombre comercial"
            maxLength={60}
          />
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm">Usar logo del negocio principal</div>
          <Toggle on={valor.usaLogo} onChange={(v) => onChange({ ...valor, usaLogo: v })} />
        </div>
        <div className="flex items-center gap-3">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/10">
            {logoVisible ? <img src={logoVisible} alt="" className="h-full w-full object-cover" /> : <span className="text-xs text-muted-foreground">Logo</span>}
          </div>
          {!valor.usaLogo && (
            <label className={cn(boton, "cursor-pointer")}>
              {subiendo === "logo" ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {valor.logo ? "Cambiar logo" : "Subir logo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void subir(e.target.files?.[0] ?? null, "logo")} />
            </label>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-sm">Foto de portada</div>
        <div className="flex items-center gap-3">
          <div className="grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/5 ring-1 ring-white/10">
            {valor.portada ? <img src={valor.portada} alt="" className="h-full w-full object-cover" /> : <span className="text-xs text-muted-foreground">Sin portada</span>}
          </div>
          <label className={cn(boton, "cursor-pointer")}>
            {subiendo === "portada" ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {valor.portada ? "Cambiar portada" : "Subir portada"}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => void subir(e.target.files?.[0] ?? null, "portada")} />
          </label>
          {valor.portada ? (
            <button type="button" className={boton} onClick={() => onChange({ ...valor, portada: null })}>
              Quitar
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
