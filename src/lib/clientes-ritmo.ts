/** Desde más de 60 días entre visitas, el cliente pasa de «+1 mes» a «+2 meses». */
const TOPE_UN_MES = 60;

/**
 * La base agrupa en «dos_meses» a todos los que vuelven cada 31 días o más. Acá se separan con la frecuencia de cada uno:
 * «mas_un_mes» de 31 a 60 días y «dos_meses» de 61 en adelante. Los demás grupos quedan igual.
 */
export function precisarGrupo<G extends string>(grupo: G, cadaDias: number | string | null | undefined): G | "mas_un_mes" {
  const dias = Math.round(Number(cadaDias ?? 0));
  return grupo === "dos_meses" && dias > 0 && dias <= TOPE_UN_MES ? "mas_un_mes" : grupo;
}

/** Los días que dice el motivo de un cambio de clasificación («Volvió: cada 42 días»). */
export const diasDelMotivo = (motivo: string | null | undefined) => {
  const n = /cada (\d+) d/.exec(motivo ?? "")?.[1];
  return n ? Number(n) : null;
};
