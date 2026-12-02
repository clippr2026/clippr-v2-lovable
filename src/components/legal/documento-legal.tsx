import * as React from "react";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "@tanstack/react-router";
import { AVISO_BORRADOR, CORREO_OFICIAL, type DocumentoLegal } from "@/lib/legal/tipos";

const esPendiente = (t: string) => t.startsWith("PENDIENTE:");

function Parrafo({ texto }: { texto: string }) {
  if (esPendiente(texto)) {
    return (
      <p className="cj-amarillo rounded-xl bg-amber-400/10 px-3 py-2 text-[15px] leading-relaxed">
        <b>Pendiente:</b> {texto.slice("PENDIENTE:".length).trim()}
      </p>
    );
  }
  return <p className="cj-texto text-base leading-relaxed">{texto}</p>;
}

/** Pantalla de un documento legal: encabezado con volver arriba, índice y apartados numerados. */
export function DocumentoLegalPagina({ doc }: { doc: DocumentoLegal }) {
  const router = useRouter();
  const volver = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.history.back();
    else window.location.assign("/");
  };
  const id = (i: number) => `${doc.clave}-${i + 1}`;

  return (
    <div className="cj-hoja cj-texto min-h-screen w-full">
      <header className="cj-hoja sticky top-0 z-20 border-b border-white/10 px-3 py-2 [html.modo-claro_&]:border-[#e4e2ee]">
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button type="button" onClick={volver} aria-label="Volver" className="cj-texto grid h-11 w-11 shrink-0 place-items-center rounded-full">
            <ArrowLeft className="h-6 w-6" />
          </button>
          <span className="cj-suave min-w-0 flex-1 truncate text-sm font-semibold">{doc.titulo}</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-16 pt-5">
        <div>
          <h1 className="font-display text-3xl font-bold leading-tight">{doc.titulo}</h1>
          <p className="cj-suave mt-2 text-base">{doc.descripcion}</p>
          <p className="cj-suave mt-2 text-sm">
            Última actualización: {doc.actualizado} · Versión {doc.version}
          </p>
        </div>

        <p className="cj-amarillo rounded-2xl bg-amber-400/10 px-4 py-3 text-sm font-semibold leading-relaxed">{AVISO_BORRADOR}</p>

        <nav aria-label="Índice" className="cj-tarjeta p-4">
          <h2 className="cj-texto mb-2 text-base font-bold">Índice</h2>
          <ol className="space-y-1.5">
            {doc.secciones.map((s, i) => (
              <li key={s.titulo}>
                <a href={`#${id(i)}`} className="cj-violeta text-[15px] font-semibold">
                  {i + 1}. {s.titulo}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {doc.secciones.map((s, i) => (
          <section key={s.titulo} id={id(i)} className="scroll-mt-20 space-y-2.5">
            <h2 className="text-xl font-bold">
              {i + 1}. {s.titulo}
            </h2>
            {s.parrafos?.map((p) => <Parrafo key={p} texto={p} />)}
            {s.lista ? (
              <ul className="cj-texto list-disc space-y-1.5 pl-6 text-base leading-relaxed">
                {s.lista.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : null}
            {s.cierre?.map((p) => <Parrafo key={p} texto={p} />)}
          </section>
        ))}

        <div className="cj-tarjeta p-4 text-center">
          <p className="cj-suave text-sm">Contacto oficial</p>
          <a href={`mailto:${CORREO_OFICIAL}`} className="cj-violeta text-lg font-bold">
            {CORREO_OFICIAL}
          </a>
        </div>
      </main>
    </div>
  );
}
