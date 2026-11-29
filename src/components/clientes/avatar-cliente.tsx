import { cn } from "@/lib/utils";

/**
 * Imagen predeterminada de TODOS los clientes: una sola para toda la app, no se guarda en cada ficha.
 * (Los profesionales usan la imagen con delantal, `avatar-barbero.webp`.)
 */
export const AVATAR_CLIENTE = "/avatar-cliente.webp";

/** Avatar circular de un cliente. Si algún día tiene foto propia (`foto`), esa tiene prioridad. */
export function AvatarCliente({ foto, className }: { foto?: string | null; className?: string }) {
  return (
    <img
      src={foto || AVATAR_CLIENTE}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      // Si la foto propia no carga, vuelve a la predeterminada.
      onError={(e) => {
        if (!e.currentTarget.src.endsWith(AVATAR_CLIENTE)) e.currentTarget.src = AVATAR_CLIENTE;
      }}
      className={cn("aspect-square shrink-0 rounded-full object-cover", className)}
    />
  );
}
