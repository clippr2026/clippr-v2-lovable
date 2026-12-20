import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Eye, EyeOff, KeyRound, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

// Piezas compartidas de Seguridad y de Mi perfil: ventana, campo de contraseña y cambio de la contraseña de la cuenta.

export const campo = "cj-texto h-12 w-full min-w-0 rounded-xl border border-white/10 bg-white/[0.04] pl-3.5 pr-12 text-base outline-none focus:border-violet-400/60";

export function Ventana({
  titulo,
  onCerrar,
  onGuardar,
  guardando,
  textoGuardar,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  onGuardar?: () => void;
  guardando?: boolean;
  /** Con texto: un solo botón a todo el ancho (sin Cancelar; se cierra con la X). */
  textoGuardar?: string;
  children: ReactNode;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      data-ventana-seguridad=""
      className="pointer-events-auto fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1rem+env(safe-area-inset-top,0px))] backdrop-blur-sm"
    >
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-[#08070f] text-white shadow-2xl ring-1 ring-violet-400/30" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 py-2 pl-5 pr-2">
          <h3 className="text-lg font-semibold">{titulo}</h3>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-11 w-11 place-items-center rounded-full text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {onGuardar && textoGuardar ? (
          <div className="shrink-0 border-t border-white/10 px-5 py-4">
            <button
              type="button"
              disabled={guardando}
              onClick={onGuardar}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
              {guardando ? "Guardando…" : textoGuardar}
            </button>
          </div>
        ) : onGuardar ? (
          <div className="flex shrink-0 items-center gap-2 border-t border-white/10 px-5 py-4">
            <button type="button" disabled={guardando} onClick={onCerrar} className="h-12 flex-1 rounded-full bg-white/5 px-4 text-base text-white/70 ring-1 ring-white/10 disabled:opacity-50">
              Cancelar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={onGuardar}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              {guardando ? <Loader2 className="size-4 animate-spin" /> : null}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function CampoClave({
  etiqueta,
  valor,
  onChange,
  autoComplete,
  placeholder,
  icono: Icono,
}: {
  etiqueta?: string;
  valor: string;
  onChange: (v: string) => void;
  autoComplete: string;
  placeholder?: string;
  icono?: typeof KeyRound;
}) {
  const [ver, setVer] = useState(false);
  return (
    <div className="block space-y-1.5">
      {etiqueta ? <span className={Icono ? "text-sm font-semibold" : "text-sm text-white/60"}>{etiqueta}</span> : null}
      <span className="relative block">
        {Icono ? <Icono className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-violet-300" /> : null}
        <input
          type={ver ? "text" : "password"}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          className={cn(campo, Icono && "pl-10")}
        />
        <button type="button" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => setVer((v) => !v)} aria-label={ver ? "Ocultar" : "Mostrar"} className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-white/55">
          {ver ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </span>
    </div>
  );
}

/** Verifica la contraseña de acceso de quien está usando la app (sin cambiar la sesión). */
export async function verificarIdentidad(email: string | null, clave: string): Promise<boolean> {
  if (!email || !clave) return false;
  const { error } = await supabase.auth.signInWithPassword({ email, password: clave });
  return !error;
}

// ───────────── Contraseña de acceso ─────────────

export function VentanaAcceso({ email, onCerrar }: { email: string | null; onCerrar: () => void }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar() {
    if (nueva.length < 8) return setError("La nueva contraseña debe tener al menos 8 caracteres.");
    if (nueva !== repetir) return setError("Las contraseñas no coinciden.");
    if (!actual) return setError("Ingresá tu contraseña actual para confirmar que sos vos.");
    setGuardando(true);
    setError(null);
    try {
      if (!(await verificarIdentidad(email, actual))) return setError("Tu contraseña actual no es correcta.");
      const { error: e } = await supabase.auth.updateUser({ password: nueva });
      if (e) return setError(/same|different/i.test(e.message) ? "La nueva contraseña tiene que ser distinta a la actual." : "No se pudo cambiar la contraseña. Probá de nuevo.");
      toast.success("Contraseña actualizada");
      onCerrar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Ventana titulo="Contraseña de acceso" onCerrar={onCerrar} onGuardar={() => void guardar()} guardando={guardando}>
      <CampoClave etiqueta="Contraseña actual" valor={actual} onChange={setActual} autoComplete="current-password" />
      <CampoClave etiqueta="Nueva contraseña (mínimo 8 caracteres)" valor={nueva} onChange={setNueva} autoComplete="new-password" />
      <CampoClave etiqueta="Repetí la nueva contraseña" valor={repetir} onChange={setRepetir} autoComplete="new-password" />
      {error ? <p className="text-sm font-semibold text-rose-300">{error}</p> : null}
      <p className="text-xs text-white/50">Es la contraseña con la que entrás a Clippr. Solo vos podés cambiarla.</p>
    </Ventana>
  );
}

