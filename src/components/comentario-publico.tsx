import * as React from "react";
import { cn } from "@/lib/utils";

/** Comentario de una reseña en las páginas públicas: máximo 4 líneas, con «Leer más». El texto no cambia. */
export function ComentarioPublico({ texto, className }: { texto: string; className?: string }) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  const [abierto, setAbierto] = React.useState(false);
  const [sobra, setSobra] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || abierto) return;
    const medir = () => setSobra(el.scrollHeight > el.clientHeight + 1);
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [texto, abierto]);
  return (
    <>
      <p ref={ref} className={cn("break-words text-sm text-white/85", !abierto && "line-clamp-4", className)}>
        "{texto}"
      </p>
      {sobra || abierto ? (
        <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="mt-1 h-8 text-sm font-semibold underline underline-offset-2">
          {abierto ? "Leer menos" : "Leer más"}
        </button>
      ) : null}
    </>
  );
}
