import { CORREO_OFICIAL, type DocumentoLegal } from "./tipos";

export const PRIVACIDAD: DocumentoLegal = {
  clave: "privacidad",
  titulo: "Política de privacidad",
  descripcion: "Qué información recopila Clippr, para qué la usa, cómo la protege y qué derechos tenés sobre ella.",
  version: "0.2-borrador",
  actualizado: "16 de diciembre de 2026",
  secciones: [
    {
      titulo: "Responsable del tratamiento",
      parrafos: [
        "Plataforma: Clippr (myclippr.com), Argentina.",
        `Contacto: ${CORREO_OFICIAL}.`,
        "Responsable: Alan Gabriel Melgar, CUIT 20-39802300-6.",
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
    },
    {
      titulo: "Suscripción y programa Recomendá y ganá",
      parrafos: [
        "De la suscripción de cada negocio guardamos su estado, vencimientos, condiciones comerciales otorgadas, pagos registrados (importe, fecha, medio y referencia) y el historial de cambios, para administrar el servicio y cumplir obligaciones contables.",
        "De quienes participan en Recomendá y ganá guardamos nombre, teléfono, código, negocios recomendados, comisiones y liquidaciones, y los datos de cobro que cargan (titular, CBU o alias y CUIT). Los datos de cobro solo los ve la propia persona y el equipo de Clippr que liquida, y no se muestran completos en pantalla.",
        "Quien participa solo ve de sus recomendados el nombre del negocio, la cantidad de sucursales y el estado de la suscripción; nunca datos de sus clientes, turnos ni cobros.",
      ],
    },
    {
      titulo: "Cámara, galería y ubicación",
      parrafos: [
        "La cámara se usa para escanear códigos QR (invitaciones y fichaje) y para sacar la selfie del fichaje. La galería se usa para elegir imágenes (foto de perfil, logo, portafolio, comprobantes).",
        "La ubicación se usa para verificar un fichaje cuando corresponde y, si lo elegís, para marcar la dirección de un local. Se toma en ese momento, una sola vez: no se recopila de forma permanente ni en segundo plano.",
        "Estos permisos se solicitan únicamente cuando hacen falta y podés negarlos o quitarlos desde tu dispositivo.",
        "Las selfies del fichaje se conservan 15 días y luego se eliminan automáticamente.",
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
        "Hoy el Asistente Clippi y el Asesor IA funcionan con la información que ya está en Clippr y no envían tus datos a un proveedor externo de inteligencia artificial. Si eso cambia, lo vamos a informar acá.",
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
        `Para pedir la baja de una reseña propia, escribinos a ${CORREO_OFICIAL}.`,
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
        "Algunos de estos proveedores pueden almacenar o procesar datos fuera de Argentina. Cuando eso ocurre, aplicamos las condiciones de seguridad y confidencialidad de cada proveedor.",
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
      ],
    },
    {
      titulo: "Conservación de datos",
      parrafos: [
        "Cuando una suscripción o la prueba gratuita vence, conservamos la información operativa del negocio por un tiempo razonable para que puedas reactivar el servicio o pedir su exportación. Después se elimina o se anonimiza, salvo lo que debamos conservar por una obligación legal.",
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
        `Podés pedir la eliminación de tu cuenta escribiendo a ${CORREO_OFICIAL}. Conservamos únicamente lo que debamos mantener por una obligación legal u otra causa legítima.`,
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
