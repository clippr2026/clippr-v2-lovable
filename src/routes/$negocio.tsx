import { createFileRoute } from "@tanstack/react-router";
import { PaginaNegocio } from "@/routes/negocio/$slug";
import { ConElegirSucursal } from "@/components/public-sucursales";

// Enlace corto de un local: myclippr.com/<local>
export const Route = createFileRoute("/$negocio")({
  head: () => ({
    meta: [
      { title: "Perfil del negocio — Clippr" },
      { name: "description", content: "Conocé el local, sus servicios y reservá tu turno online." },
    ],
  }),
  component: () => {
    const { negocio } = Route.useParams();
    const slug = negocio.toLowerCase();
    return (
      <ConElegirSucursal slug={slug}>
        <PaginaNegocio slug={slug} />
      </ConElegirSucursal>
    );
  },
});
