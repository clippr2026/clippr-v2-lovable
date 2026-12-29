import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCanalReserva } from "@/lib/canal-reserva";
import { PaginaReserva } from "@/routes/reservar/$slug";
import { PaginaNegocio } from "@/routes/negocio/$slug";

// Enlace corto de un profesional: myclippr.com/<local>/<nombre>
export const Route = createFileRoute("/$negocio_/$profesional")({
  head: () => ({
    meta: [
      { title: "Reservar turno — Clippr" },
      { name: "description", content: "Reservá tu turno online." },
    ],
  }),
  component: EnlaceProfesional,
});

type Destino = { profesional: string | null; sucursal: string | null };

function EnlaceProfesional() {
  const params = Route.useParams();
  const negocio = params.negocio.toLowerCase();
  const profesional = params.profesional.toLowerCase();
  useCanalReserva(negocio);
  const [destino, setDestino] = React.useState<Destino | null | undefined>(undefined);

  React.useEffect(() => {
    let vigente = true;
    setDestino(undefined);
    void (supabase as unknown as { rpc: (n: string, a: unknown) => PromiseLike<{ data: unknown; error: unknown }> })
      .rpc("resolver_enlace", { p_negocio: negocio, p_profesional: profesional })
      .then(({ data, error }) => vigente && setDestino(error ? null : ((data as Destino | null) ?? null)));
    return () => {
      vigente = false;
    };
  }, [negocio, profesional]);

  // myclippr.com/<negocio>/<sucursal>: la página de esa sucursal.
  if (destino && !destino.profesional) return <PaginaNegocio slug={negocio} sucursal={destino.sucursal} />;
  if (destino && destino.profesional) return <PaginaReserva key={destino.profesional} slug={negocio} inicio={{ perfil: destino.profesional, sucursal: destino.sucursal }} />;
  return (
    <main className="grid min-h-dvh place-items-center bg-[#08070b] px-6 text-center text-white">
      {destino === undefined ? (
        <Loader2 className="h-7 w-7 animate-spin text-violet-300" aria-label="Cargando" />
      ) : (
        <div className="space-y-3">
          <h1 className="text-xl font-bold">Este enlace no está disponible</h1>
          <p className="text-white/60">Podés reservar desde la página del local.</p>
          <a href={`/${negocio}`} className="inline-flex h-11 items-center rounded-full bg-violet-600 px-5 font-semibold">Ver el local</a>
        </div>
      )}
    </main>
  );
}
