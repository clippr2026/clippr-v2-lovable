import { CORREO_OFICIAL, type DocumentoLegal } from "./tipos";

export const PRIVACIDAD: DocumentoLegal = {
  clave: "privacidad",
  titulo: "Política de privacidad",
  descripcion: "Qué información recopila Clippr, para qué la usa, cómo la protege y qué derechos tenés sobre ella.",
  version: "0.1-borrador",
  actualizado: "2 de diciembre de 2026",
  secciones: [
    {
      titulo: "Responsable del tratamiento",
      parrafos: [
        "Plataforma: Clippr (myclippr.com), Argentina.",
        `Contacto: ${CORREO_OFICIAL}.`,
        "PENDIENTE: nombre o razón social del responsable y CUIT (20-39802300-6, informado y todavía sin validar).",
        "Cuando un negocio carga datos de sus clientes y de su equipo, ese negocio decide para qué los usa: Clippr los procesa para prestarle el servicio.",
      ],
    },
    {
      titulo: "Datos que recopilamos",
      parrafos: ["Solo recopilamos los datos necesarios para que la plataforma funcione:"],
      lista: [
        "Nombre y apellido, correo electrónico y teléfono.",
        "Información de la cuenta: rol, permisos, invitaciones y vinculación con negocios.",
        "Información del negocio y de sus sucursales: dirección, horarios, servicios y equipo.",
        "Datos de clientes que cargan los negocios o que los propios clientes completan al reservar.",
        "Reservas y turnos.",
        "Información de caja: ingresos, cobros, señas y gastos; comisiones, liquidaciones e inventario.",
        "Fotografías, imágenes y portafolios que subís.",
        "Reseñas y perfiles profesionales.",
        "Registros de asistencia (fichaje).",
        "Información técnica y de seguridad: tipo de dispositivo y navegador, y registros de acceso.",
        "Conversaciones con Clippi y con soporte.",
      ],
      cierre: ["PENDIENTE: confirmar esta lista con el equipo técnico antes de publicar, para que incluya únicamente lo que realmente se recopila."],
    },
    {
      titulo: "Cámara, galería y ubicación",
      parrafos: [
        "La cámara se usa para escanear códigos QR (invitaciones y fichaje) y para sacar la selfie del fichaje. La galería se usa para elegir imágenes (foto de perfil, logo, portafolio, comprobantes).",
        "La ubicación se usa para verificar un fichaje cuando corresponde y, si lo elegís, para marcar la dirección de un local. Se toma en ese momento, una sola vez: no se recopila de forma permanente ni en segundo plano.",
        "Estos permisos se solicitan únicamente cuando hacen falta y podés negarlos o quitarlos desde tu dispositivo.",
        "Las selfies del fichaje se conservan 15 días y luego se eliminan automáticamente. PENDIENTE: confirmar los plazos definitivos con asesoramiento legal.",
      ],
    },
    {
      titulo: "Finalidad del tratamiento",
      parrafos: ["Usamos los datos para prestar el servicio y sus funciones contratadas:"],
      lista: [
        "crear y administrar cuentas, roles, permisos e invitaciones;",
        "gestionar reservas, agenda, clientes, equipo, caja y demás operaciones del negocio;",
        "publicar las páginas y los perfiles que vos habilitás;",
        "enviar avisos y confirmaciones necesarios para usar la plataforma;",
        "brindar soporte, mantener la seguridad y prevenir fraudes y abusos;",
        "cumplir obligaciones legales.",
      ],
    },
    {
      titulo: "Inteligencia artificial y soporte",
      parrafos: [
        "El Asistente Clippi y el Asesor IA usan la información de tu negocio que ya está en Clippr para responder y generar análisis orientativos. Procuramos no usar ni compartir información de clientes que no sea necesaria.",
        "Si le pedís a Clippi hablar con una persona, la conversación se deriva a soporte humano y el equipo de soporte recibe el historial de esa consulta para que no tengas que explicar de nuevo tu problema.",
        "PENDIENTE: verificar si interviene algún proveedor externo de inteligencia artificial y, de ser así, nombrarlo y describir qué datos recibe.",
      ],
    },
    {
      titulo: "Perfiles públicos y bolsa de trabajo",
      parrafos: [
        "Pueden hacerse públicos, según lo que el negocio o la persona habilite: el nombre y la foto del profesional, su especialidad, su «Sobre mí», su portafolio y sus reseñas; la página de reservas del negocio (nombre, logo, dirección, horarios, servicios y equipo); las ofertas laborales y las postulaciones, que ven los negocios a los que te postulás.",
        "Respetamos las configuraciones de privacidad y visibilidad que elijas. Tu correo, tu teléfono y tus datos de acceso no se publican.",
      ],
    },
    {
      titulo: "Reseñas y reputación",
      parrafos: [
        "Las reseñas se publican asociadas al profesional y al negocio, con el nombre y, si lo hay, la foto del cliente que la escribió. Se conservan mientras sigan vigentes las reglas de reputación de la plataforma, y se pueden moderar o retirar si incumplen los términos.",
        "PENDIENTE: definir el plazo de conservación y el procedimiento para pedir la baja de una reseña propia.",
      ],
    },
    {
      titulo: "Comunicaciones",
      parrafos: [
        "Enviamos comunicaciones operativas y de seguridad (confirmaciones de turnos, recordatorios, invitaciones, avisos de cuenta). Son necesarias para usar la plataforma.",
        "Las comunicaciones comerciales (promociones y novedades) son distintas, se envían solo con tu consentimiento y podés dejar de recibirlas cuando quieras sin perder los avisos necesarios.",
      ],
    },
    {
      titulo: "Proveedores externos",
      parrafos: ["Para prestar el servicio trabajamos con proveedores de infraestructura que procesan datos por nuestra cuenta:"],
      lista: [
        "Supabase: base de datos, autenticación y almacenamiento de archivos.",
        "Vercel: alojamiento de la aplicación.",
        "Resend: envío de correos electrónicos.",
        "OpenStreetMap (Nominatim) y Photon: búsqueda de direcciones, que reciben el texto de la dirección que escribís.",
        "Notificaciones push de tu navegador o dispositivo.",
      ],
      cierre: [
        "Algunos de estos proveedores pueden almacenar o procesar datos fuera de Argentina. PENDIENTE: verificar los países, los contratos y las garantías aplicables a las transferencias internacionales.",
        "Todavía no hay un proveedor de pagos definido para las suscripciones; cuando lo haya, lo vamos a informar acá.",
      ],
    },
    {
      titulo: "Seguridad",
      parrafos: ["Aplicamos las siguientes medidas:"],
      lista: [
        "autenticación de usuarios con contraseña;",
        "controles de acceso por rol y por negocio: cada persona ve solo la información de los negocios a los que pertenece y que su rol le permite;",
        "reglas de seguridad a nivel de base de datos que separan la información de cada negocio;",
        "revocación inmediata del acceso cuando una persona se desvincula;",
        "comunicación cifrada entre tu dispositivo y Clippr.",
      ],
      cierre: [
        "Ningún sistema es infalible. Si detectamos un incidente que afecte tus datos, te lo vamos a informar según corresponda.",
        "PENDIENTE: revisar esta lista para que describa exactamente lo implementado y no prometa más.",
      ],
    },
    {
      titulo: "Conservación de datos",
      parrafos: [
        "Propuesta inicial: conservar la información operativa del negocio durante 90 días después del vencimiento de su suscripción o de la prueba gratuita. En ese período se puede recuperar reactivando el servicio y se facilitará su exportación por un mecanismo seguro.",
        "PENDIENTE: este plazo de 90 días está sujeto a aprobación y revisión legal.",
        "Los datos personales, los registros fiscales, las copias de seguridad y demás información se conservan solo el tiempo que corresponda a su finalidad y a las obligaciones legales aplicables.",
      ],
    },
    {
      titulo: "Eliminación de cuenta",
      parrafos: ["Son tres cosas distintas:"],
      lista: [
        "Desvincularse de un negocio: perdés el acceso a ese negocio, pero tu cuenta y tu perfil profesional, si lo tenés, siguen existiendo.",
        "Cancelar una suscripción: detiene las próximas renovaciones. No elimina tu cuenta ni tus datos.",
        "Eliminar tu cuenta personal: borra tu cuenta y tus datos personales.",
      ],
      cierre: [
        `Podés pedir la eliminación de tu cuenta desde la aplicación o escribiendo a ${CORREO_OFICIAL}. Conservamos únicamente lo que debamos mantener por una obligación legal u otra causa legítima.`,
        "PENDIENTE: la opción de eliminar la cuenta desde la aplicación todavía no está disponible; por ahora se pide por correo.",
      ],
    },
    {
      titulo: "Derechos de los usuarios",
      parrafos: [
        "Tenés derecho a acceder a tus datos, a rectificarlos y actualizarlos, y a pedir su supresión, además de los demás derechos que reconoce la legislación argentina de protección de datos personales (Ley 25.326 y normas complementarias).",
        "Para ejercerlos, escribinos. La Agencia de Acceso a la Información Pública es el órgano de control de esa ley y atiende denuncias y reclamos.",
      ],
    },
    {
      titulo: "Actualizaciones y contacto",
      parrafos: [
        "Si cambiamos esta política de manera importante, te lo vamos a informar y, cuando corresponda, te vamos a pedir que la aceptes de nuevo.",
        `Contacto: ${CORREO_OFICIAL}.`,
      ],
    },
  ],
};
