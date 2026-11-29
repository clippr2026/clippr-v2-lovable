import * as React from "react";
import { grupoInfo, type ClientGrupo } from "@/components/clientes/grupo-cliente";

// Imagen de perfil predeterminada de Clippr (la misma del resto de la app).
const AVATAR_PREDETERMINADO = "/avatar-barbero.webp";

/** Una ficha del listado de clientes. */
export function FilaCliente({
  nombre,
  detalle,
  grupo,
  valor,
  seleccionada,
  onClick,
  children,
}: {
  nombre: string;
  detalle: string;
  grupo: ClientGrupo | null | undefined;
  /** Valor histórico del cliente. */
  valor: number;
  seleccionada?: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  const info = grupoInfo(grupo);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={seleccionada || undefined}
      className="cj-tarjeta cli-fila flex w-full touch-manipulation items-center gap-3 rounded-2xl! p-3 text-left active:scale-[0.99]"
    >
      <img src={AVATAR_PREDETERMINADO} alt="" width={48} height={48} loading="lazy" decoding="async" className="size-12 shrink-0 rounded-full bg-white object-cover" />
      <span className="min-w-0 flex-1">
        <span className="cj-texto block break-words text-[15px] font-semibold leading-snug">{nombre}</span>
        <span className="cj-suave block text-[13px] leading-snug">{detalle}</span>
        {info && (
          <span className="cli-color mt-0.5 block text-[13px] font-semibold" style={{ "--cli": info.rgb } as React.CSSProperties}>
            {info.corto.charAt(0) + info.corto.slice(1).toLowerCase()}
          </span>
        )}
        {children}
      </span>
      <span className="shrink-0 text-right">
        <span className="cj-texto block text-base font-bold tabular-nums">${valor.toLocaleString("es-AR")}</span>
        <span className="cj-suave block text-[12px]">Valor histórico</span>
      </span>
    </button>
  );
}
