import * as React from "react";

/** Muestra el comprobante en pantalla, sea foto o PDF. */
export function VistaComprobante({ mime, data }: { mime: string; data: string }) {
  const esPdf = mime === "application/pdf";
  // Dirección temporal del archivo: abrir un «data:» en otra pestaña está bloqueado en los navegadores.
  const url = React.useMemo(() => {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }, [mime, data]);
  React.useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // En iPhone un PDF se ve como imagen (primera página); donde no se puede, se usa el visor del navegador.
  const [sinImagen, setSinImagen] = React.useState(false);

  if (!esPdf) return <img src={url} alt="Comprobante de la seña" className="max-h-full max-w-full object-contain" />;
  return (
    <div className="flex h-full w-full flex-col items-center gap-3 py-1">
      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto">
        {sinImagen ? (
          <iframe src={url} title="Comprobante de la seña" className="h-full w-full rounded-xl bg-[#ffffff]" />
        ) : (
          <img src={url} alt="Comprobante de la seña" onError={() => setSinImagen(true)} className="max-h-full max-w-full rounded-xl bg-[#ffffff] object-contain" />
        )}
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="pr-agregar inline-flex h-10 shrink-0 items-center rounded-full px-5 text-sm font-semibold">
        Abrir el PDF completo
      </a>
    </div>
  );
}
