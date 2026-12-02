import { Check, Scissors, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

/** «¿También sos profesional?»: para quien se une con un rol que no es Profesional. Es independiente del rol. */
export function PreguntaProfesional({ valor, onChange }: { valor: boolean; onChange: (v: boolean) => void }) {
  const opcion = (si: boolean, Icono: typeof Scissors, titulo: string, detalle: string) => {
    const activa = valor === si;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={activa}
        onClick={() => onChange(si)}
        className={cn("flex w-full items-center gap-3 rounded-2xl p-3 text-left transition", activa ? "pr-opcion ring-2 ring-violet-400/60" : "pr-opcion")}
      >
        <Icono className="cj-violeta h-6 w-6 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="cj-texto block text-base font-bold">{titulo}</span>
          <span className="cj-suave block text-sm">{detalle}</span>
        </span>
        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border-2", activa ? "border-violet-400 bg-violet-500 text-white" : "border-white/30")}>
          {activa ? <Check className="h-4 w-4" /> : null}
        </span>
      </button>
    );
  };
  return (
    <div role="radiogroup" aria-label="¿También sos profesional?" className="space-y-2.5">
      <div>
        <h2 className="cj-texto text-xl font-bold">¿También sos profesional?</h2>
        <p className="cj-suave mt-1 text-sm">Creá tu perfil profesional si también realizás servicios o querés acceder a oportunidades laborales.</p>
      </div>
      {opcion(true, Scissors, "Sí, soy profesional", "Crear mi perfil profesional.")}
      {opcion(false, UserRound, "No, por ahora", "Continuar sin perfil profesional.")}
      <p className="cj-suave text-center text-sm">También podés crearlo más adelante desde Mi perfil.</p>
    </div>
  );
}
