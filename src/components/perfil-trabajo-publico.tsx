import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";

export type PerfilTrabajo = { bio?: string | null; specialties?: string[] | null; photos?: string[] | null };

/** Descripción, especialidades y portafolio en la página de reservas. Lo que no está cargado no ocupa lugar. */
export function PerfilTrabajoPublico({ perfil, nombre, fondo, borde, texto, sinEspecialidades = false }: { perfil: PerfilTrabajo; nombre: string; fondo: string; borde: string; texto: string; /** Las especialidades se muestran aparte, dentro de la tarjeta del profesional. */ sinEspecialidades?: boolean }) {
  const [ampliada, setAmpliada] = React.useState<number | null>(null);
  const bio = perfil.bio?.trim() ?? "";
  const especialidades = sinEspecialidades ? [] : (perfil.specialties ?? []).filter((x) => x.trim());
  const fotos = (perfil.photos ?? []).filter(Boolean);
  if (!bio && especialidades.length === 0 && fotos.length === 0) return null;
  const letra: React.CSSProperties = { color: texto, WebkitTextFillColor: texto };
  const caja: React.CSSProperties = { background: fondo, borderColor: borde };
  return (
    <div className="mt-4 space-y-4">
      {bio ? (
        <section>
          <h4 className="mb-1.5 text-sm font-bold">Sobre {nombre.split(" ")[0]}</h4>
          <p className="whitespace-pre-line break-words rounded-2xl border p-3.5 text-sm leading-relaxed" style={{ ...caja, ...letra }}>{bio}</p>
        </section>
      ) : null}
      {especialidades.length > 0 ? (
        <section>
          <h4 className="mb-1.5 text-sm font-bold">Especialidades</h4>
          <ul className="flex flex-wrap gap-2">
            {especialidades.map((e) => (
              <li key={e} className="rounded-full border px-3.5 py-1.5 text-sm font-semibold" style={{ ...caja, ...letra }}>{e}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {fotos.length > 0 ? (
        <section>
          <h4 className="mb-1.5 text-sm font-bold">Trabajos</h4>
          <div className="grid grid-cols-3 gap-2">
            {fotos.map((url, i) => (
              <button key={url} type="button" onClick={() => setAmpliada(i)} aria-label={`Ampliar trabajo ${i + 1} de ${fotos.length}`} className="aspect-square overflow-hidden rounded-xl border" style={{ borderColor: borde }}>
                <img src={url} alt={`Trabajo ${i + 1} de ${nombre}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {ampliada != null && fotos[ampliada] ? <Ampliada fotos={fotos} indice={ampliada} onIndice={setAmpliada} nombre={nombre} /> : null}
    </div>
  );
}

function Ampliada({ fotos, indice, onIndice, nombre }: { fotos: string[]; indice: number; onIndice: (i: number | null) => void; nombre: string }) {
  useBodyScrollLock(true);
  const mover = (n: number) => onIndice((indice + n + fotos.length) % fotos.length);
  React.useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onIndice(null);
      if (e.key === "ArrowRight") mover(1);
      if (e.key === "ArrowLeft") mover(-1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });
  const toque = React.useRef<number | null>(null);
  const boton = "grid h-11 w-11 place-items-center rounded-full bg-white/15";
  const blanco: React.CSSProperties = { color: "#fff" };
  return createPortal(
    <div
      role="dialog"
      aria-label="Foto ampliada"
      className="fixed inset-0 z-[10050] flex flex-col bg-black/95"
      onClick={() => onIndice(null)}
      onTouchStart={(e) => (toque.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const dx = toque.current == null ? 0 : e.changedTouches[0].clientX - toque.current;
        toque.current = null;
        if (fotos.length > 1 && Math.abs(dx) > 45) mover(dx < 0 ? 1 : -1);
      }}
    >
      <div className="flex justify-end px-3 pt-[calc(env(safe-area-inset-top,0px)+12px)]">
        <button type="button" onClick={() => onIndice(null)} aria-label="Cerrar" className={boton} style={blanco}>
          <X className="h-5 w-5" style={blanco} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <img src={fotos[indice]} alt={`Trabajo ${indice + 1} de ${nombre}`} className="max-h-full max-w-full rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
      </div>
      {fotos.length > 1 ? (
        <div className="flex items-center justify-center gap-6 pb-[calc(env(safe-area-inset-bottom,0px)+16px)]" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => mover(-1)} aria-label="Foto anterior" className={boton}><ChevronLeft className="h-5 w-5" style={blanco} /></button>
          <span className="text-sm font-semibold tabular-nums" style={{ ...blanco, WebkitTextFillColor: "#fff" }}>{indice + 1} / {fotos.length}</span>
          <button type="button" onClick={() => mover(1)} aria-label="Foto siguiente" className={boton}><ChevronRight className="h-5 w-5" style={blanco} /></button>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
