type Acceso = { role?: string | null; professional_id?: string | null } | null | undefined;

/**
 * Perfil profesional ligado a la cuenta. Sale de su acceso (team_members.professional_id); el dato de
 * la tabla de perfiles solo respalda accesos de profesional antiguos y a quien no tiene fila de equipo.
 * Un acceso retirado no queda atado a ningún perfil, salvo el de la persona dueña: entra siempre,
 * aunque su fila de equipo figure suspendida.
 */
export function perfilVinculado(acceso: Acceso, activo: boolean, esDueno: boolean, delPerfil: string | null): string | null {
  if (!acceso) return delPerfil;
  if (!activo && !esDueno) return null;
  return acceso.professional_id ?? (acceso.role === "profesional" || esDueno ? delPerfil : null);
}
