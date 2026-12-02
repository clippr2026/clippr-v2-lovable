import * as React from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/** Cada persona cambia su propia contraseña desde «Mi perfil». Nadie más puede cambiársela. */
export function CambiarContrasena() {
  const [clave, setClave] = React.useState("");
  const [repetir, setRepetir] = React.useState("");
  const [ver, setVer] = React.useState(false);
  const [ocupado, setOcupado] = React.useState(false);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (clave.length < 8) return toast.error("La contraseña debe tener al menos 8 caracteres.");
    if (clave !== repetir) return toast.error("Las contraseñas no coinciden.");
    setOcupado(true);
    const { error } = await supabase.auth.updateUser({ password: clave });
    setOcupado(false);
    if (error) return toast.error(/same|different/i.test(error.message) ? "La nueva contraseña tiene que ser distinta a la actual." : "No se pudo cambiar la contraseña. Probá de nuevo.");
    setClave("");
    setRepetir("");
    toast.success("Contraseña actualizada");
  }

  const campo = "pr-campo cj-texto h-12 w-full min-w-0 rounded-2xl pl-12 pr-12 text-base font-semibold focus:outline-none";
  return (
    <form onSubmit={guardar} className="cj-tarjeta space-y-3 p-3.5">
      <h2 className="cj-texto text-base font-bold">Contraseña</h2>
      <div className="relative">
        <KeyRound className="cj-violeta pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
        <input type={ver ? "text" : "password"} value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" placeholder="Nueva contraseña" className={campo} />
        <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"} className="cj-suave absolute right-1.5 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full">
          {ver ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
      <div className="relative">
        <KeyRound className="cj-violeta pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
        <input type={ver ? "text" : "password"} value={repetir} onChange={(e) => setRepetir(e.target.value)} autoComplete="new-password" placeholder="Repetí la contraseña" className={campo} />
      </div>
      <button type="submit" disabled={ocupado || !clave} className="pr-opcion h-11 w-full rounded-full text-base font-bold disabled:opacity-50">
        {ocupado ? "Guardando…" : "Cambiar contraseña"}
      </button>
    </form>
  );
}
