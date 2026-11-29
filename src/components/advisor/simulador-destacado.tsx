import { ArrowRight, Calculator } from "lucide-react";

/** Entrada al Simulador de precios en Diagnóstico: tarjeta propia, porque es una herramienta y no una estadística más. */
export function SimuladorDestacado({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="cj-simulador p-4">
      <div className="flex items-center gap-3">
        <span className="cj-simulador-icono grid size-12 shrink-0 place-items-center rounded-2xl">
          <Calculator className="cj-violeta size-6" />
        </span>
        <div className="min-w-0">
          <h2 className="cj-texto text-xl font-bold leading-tight">Simulador de precios</h2>
          <p className="cj-violeta text-sm font-semibold">Tomá mejores decisiones</p>
        </div>
      </div>
      <p className="cj-suave mt-3 text-sm leading-relaxed">
        Descubrí cuánto podrías ganar aumentando tus precios y cómo impactaría una posible pérdida de clientes.
      </p>
      <button type="button" onClick={onOpen} className="cj-simulador-boton mt-3.5 flex min-h-12 w-full touch-manipulation items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-bold active:scale-[0.99]">
        Simular aumento de precios <ArrowRight className="size-4 shrink-0" />
      </button>
    </section>
  );
}
