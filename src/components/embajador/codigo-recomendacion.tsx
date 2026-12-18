// «¿Te recomendó alguien?» en el registro de un negocio. Se completa solo si la persona llegó con el enlace
// /r/CÓDIGO; si no, se puede escribir. Solo se envía un código válido; el servidor vuelve a validarlo
// (y descarta autorreferidos) al crear el negocio.
import * as React from "react";
import { Gift } from "lucide-react";
import { codigoRecordado, infoCodigo, normalizarCodigo } from "@/lib/embajador";

export function CodigoRecomendacion({ className, onValido }: { className: string; onValido: (codigo: string | null) => void }) {
  const [codigo, setCodigo] = React.useState("");
  const [estado, setEstado] = React.useState<{ tipo: "vacio" } | { tipo: "revisando" } | { tipo: "valido"; nombre: string } | { tipo: "invalido" }>({ tipo: "vacio" });

  React.useEffect(() => {
    const recordado = codigoRecordado();
    if (recordado) setCodigo(recordado);
  }, []);

  React.useEffect(() => {
    const limpio = normalizarCodigo(codigo);
    if (!limpio) {
      setEstado({ tipo: "vacio" });
      onValido(null);
      return;
    }
    setEstado({ tipo: "revisando" });
    onValido(null);
    const t = window.setTimeout(() => {
      void infoCodigo(limpio).then((r) => {
        if (normalizarCodigo(codigo) !== limpio) return;
        if (r.valido && r.codigo) {
          setEstado({ tipo: "valido", nombre: r.nombre ?? "" });
          onValido(r.codigo);
        } else {
          setEstado({ tipo: "invalido" });
          onValido(null);
        }
      });
    }, 400);
    return () => window.clearTimeout(t);
  }, [codigo, onValido]);

  return (
    <label className="block">
      <span className="mb-1.5 block text-base font-semibold text-white/85">¿Te recomendó alguien? (opcional)</span>
      <span className="relative block">
        <Gift className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-violet-300" />
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase())}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="Código de recomendación"
          className={className}
        />
      </span>
      {estado.tipo === "valido" ? <span className="mt-1.5 block text-sm font-semibold text-emerald-300">Te recomendó {estado.nombre || "un usuario de Clippr"}</span> : null}
      {estado.tipo === "invalido" ? <span className="mt-1.5 block text-sm text-rose-300">Ese código no existe o no está activo.</span> : null}
    </label>
  );
}
