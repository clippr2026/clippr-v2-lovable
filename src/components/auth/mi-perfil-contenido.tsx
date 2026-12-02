import * as React from "react";
import { toast } from "sonner";
import { ProfessionalProfileForm, type ApiFormulario } from "@/components/auth/professional-profile-form";
import { crearPerfilProfesional, useTienePerfilProfesional } from "@/lib/perfil-profesional";

/**
 * Contenido de «Mi perfil»: datos personales (foto, nombre y datos) y, aparte y opcional, el perfil profesional.
 * Es el mismo para toda cuenta; lo usan la pantalla «Mi perfil» y la pestaña Perfil del propietario en Equipo.
 */

export function MiPerfilContenido({
  userId,
  defaultName,
  sinBotones = false,
  simplificado = false,
  registrarPersonal,
  registrarProfesional,
  alCambiarFoto,
  filaProfesional,
}: {
  userId: string;
  defaultName: string;
  /** Dentro de una ventana con su propio «Guardar cambios»: los formularios no llevan botón y guardan desde afuera. */
  sinBotones?: boolean;
  /** Perfil del propietario en Equipo: sin WhatsApp, valoración, zona, referencias ni Instagram. */
  simplificado?: boolean;
  registrarPersonal?: (api: ApiFormulario) => void;
  registrarProfesional?: (api: ApiFormulario) => void;
  /** Avisa la foto actual (también la que se está cambiando) a quien la muestra en su encabezado. */
  alCambiarFoto?: (url: string) => void;
  /** Fila extra al comienzo del perfil profesional (por ejemplo, el interruptor de visibilidad en la página de reservas). */
  filaProfesional?: React.ReactNode;
}) {
  const [version, setVersion] = React.useState(0);
  const tieneProfesional = useTienePerfilProfesional(userId, version);
  const [creando, setCreando] = React.useState(false);
  async function crearProfesional() {
    setCreando(true);
    const ok = await crearPerfilProfesional(userId, defaultName);
    setCreando(false);
    if (!ok) return toast.error("No se pudo crear tu perfil profesional. Probá de nuevo.");
    setVersion((n) => n + 1);
  }
  return (
    <div className="space-y-4">
      <section className="space-y-3">
        <h2 className="cj-texto px-1 text-lg font-bold">Datos personales</h2>
        <ProfessionalProfileForm modo="personal" userId={userId} defaultName={defaultName} sinBoton={sinBotones} simplificado={simplificado} registrar={registrarPersonal} alCambiarFoto={alCambiarFoto} />
      </section>
      <section className="cj-linea space-y-3 border-t pt-4">
        <h2 className="cj-texto px-1 text-lg font-bold">Perfil profesional</h2>
        {tieneProfesional === null ? null : tieneProfesional ? (
          <>
            <ProfessionalProfileForm modo="profesional" userId={userId} defaultName={defaultName} sinBoton={sinBotones} simplificado={simplificado} registrar={registrarProfesional} />
            {/* Al final, después de Portafolio (p. ej. «Aceptar reservas en línea» en Equipo). */}
            {filaProfesional}
          </>
        ) : (
          <div className="cj-tarjeta space-y-3 p-4">
            <p className="cj-suave text-sm">
              Es opcional. Si realizás cortes, tratamientos u otros servicios, podés crear tu perfil profesional con descripción, especialidades y portafolio. Es independiente de tu rol, y tenerlo no significa atender clientes: eso lo autoriza el negocio.
            </p>
            <button type="button" onClick={() => void crearProfesional()} disabled={creando} className="pr-guardar h-12 w-full rounded-full text-base font-bold disabled:opacity-50">
              {creando ? "Creando…" : "Crear perfil profesional"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
