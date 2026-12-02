export type SeccionLegal = {
  titulo: string;
  /** Un párrafo por elemento. Los que empiezan con «PENDIENTE:» se muestran destacados: falta confirmar o revisar. */
  parrafos?: string[];
  lista?: string[];
  /** Párrafos que van después de la lista. */
  cierre?: string[];
};

export type DocumentoLegal = {
  clave: "terminos" | "privacidad" | "reembolsos";
  titulo: string;
  descripcion: string;
  /** Versión del documento: es lo que se guarda al aceptar (ver aceptación en el registro). */
  version: string;
  actualizado: string;
  secciones: SeccionLegal[];
};

export const CORREO_OFICIAL = "myclippr@gmail.com";
export const AVISO_BORRADOR =
  "Borrador para revisión legal. Todavía no es la versión definitiva: los puntos marcados como pendientes deben confirmarse y aprobarse antes de publicarse.";
