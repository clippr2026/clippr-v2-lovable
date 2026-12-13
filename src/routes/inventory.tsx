import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Topbar } from "@/components/topbar";
import { InventarioTab } from "@/components/cash-register/inventario-tab";
import { useAuth } from "@/hooks/use-auth";
import { AccessDenied, usePermGuard } from "@/hooks/use-perm-guard";

export const Route = createFileRoute("/inventory")({
  head: () => ({
    meta: [
      { title: "Inventario — Clippr" },
      { name: "description", content: "Stock de productos y movimientos." },
    ],
  }),
  component: InventoryPage,
});

// Inventario y Precios son pestañas de Caja: exigen el mismo permiso también por dirección directa.
function InventoryPage() {
  const hasAccess = usePermGuard("caja");
  if (!hasAccess) return <AccessDenied />;
  return <InventoryPageContent />;
}

function InventoryPageContent() {
  const { businessId, profile } = useAuth();
  return (
    <AppShell>
      <Topbar title="Inventario" subtitle="Stock, ingresos y retiros" />
      <div className="animate-fade-up">
        <InventarioTab businessId={businessId} userEmail={profile?.email ?? null} />
      </div>
    </AppShell>
  );
}

