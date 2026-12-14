// Un Embajador Clippr independiente crea su propio negocio cuando quiere. Usa el mismo alta del servidor que cualquier
// negocio nuevo (crear_mi_negocio_v1: negocio, sucursal principal «Casa Central», perfil de dueño). Su perfil de embajador
// sigue siendo el mismo: es de la cuenta, no del negocio. Su propio negocio nunca queda atribuido a sí mismo.
import * as React from "react";
import { Store } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const BOTON = "h-12 w-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 text-base font-bold text-white disabled:opacity-50";

export function CrearMiNegocio() {
  const [nombre, setNombre] = React.useState("");
  const [creando, setCreando] = React.useState(false);
  const [error, setError] = React.useState("");

  async function crear() {
    setCreando(true);
    setError("");
    const { error: err } = await (supabase as any).rpc("crear_mi_negocio_v1", { p_nombre: nombre.trim() });
    if (err) {
      setCreando(false);
      setError(/equipo/i.test(err.message ?? "") ? "Tu cuenta ya forma parte del equipo de un negocio." : "No se pudo crear el negocio. Probá de nuevo.");
      return;
    }
    // Recarga completa: la sesión vuelve a leer el negocio nuevo y abre el panel del dueño.
    window.location.assign("/dashboard");
  }

  return (
    <div className="cj-tarjeta space-y-3 rounded-2xl px-3.5 py-4">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-300/25">
        <Store className="h-8 w-8" />
      </div>
      <div className="text-center">
        <div className="font-display text-xl font-bold">Creá tu negocio</div>
        <p className="mt-1 text-base text-white/65">Con tu misma cuenta. Seguís siendo Embajador Clippr con tu código, tus recomendados y tu historial.</p>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Nombre del negocio</span>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={80}
          placeholder="Ej.: Barbería Centro"
          className="h-11 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 text-base outline-none focus:border-violet-400/60"
        />
      </label>
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      <button type="button" disabled={creando || nombre.trim().length < 2} onClick={() => void crear()} className={BOTON}>
        {creando ? "Creando…" : "Crear mi negocio"}
      </button>
    </div>
  );
}
