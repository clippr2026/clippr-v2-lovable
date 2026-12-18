import { CORREO_OFICIAL, type DocumentoLegal } from "./tipos";

export const TERMINOS: DocumentoLegal = {
  clave: "terminos",
  titulo: "Términos y condiciones de uso",
  descripcion: "Las reglas para usar Clippr, la plataforma de gestión para barberías, peluquerías y otros negocios de servicios.",
  version: "0.2-borrador",
  actualizado: "16 de diciembre de 2026",
  secciones: [
    {
      titulo: "Aceptación de los términos",
      parrafos: [
        "El acceso y el uso de Clippr (myclippr.com y sus aplicaciones) están sujetos a estos términos y condiciones y a la Política de privacidad y la Política de reembolsos y cancelaciones.",
        "Al crear una cuenta, aceptar una invitación o usar la plataforma, declarás que los leíste y que los aceptás. Si no estás de acuerdo, no uses Clippr.",
      ],
    },
    {
      titulo: "Descripción del servicio",
      parrafos: ["Clippr es una plataforma de gestión para barberías, peluquerías y otros negocios que ofrecen servicios. Incluye herramientas de:"],
      lista: [
        "agenda y reservas, con página de reservas propia del negocio;",
        "clientes, equipo, fichaje y asistencia;",
        "caja, gastos, inventario, comisiones y liquidaciones;",
        "estadísticas y reportes;",
        "bolsa de trabajo, reseñas y perfiles profesionales;",
        "inteligencia artificial (Asesor IA y Asistente Clippi) y soporte.",
      ],
      cierre: ["Las funciones disponibles pueden variar según el plan y pueden cambiar con el tiempo."],
    },
    {
      titulo: "Titular del servicio",
      parrafos: [
        "Plataforma: Clippr. Sitio web: myclippr.com. País: Argentina.",
        `Correo oficial de contacto: ${CORREO_OFICIAL}.`,
        "Titular: Alan Gabriel Melgar, CUIT 20-39802300-6.",
      ],
    },
    {
      titulo: "Cuentas, roles y permisos",
      parrafos: [
        "Para crear una cuenta en Clippr tenés que ser mayor de 18 años.",
        "Cada persona usa una cuenta personal. Dentro de un negocio puede tener uno de estos roles:",
      ],
      lista: [
        "Propietario: administra el negocio, su equipo, sus datos y la suscripción.",
        "Socio: participa de la gestión con los permisos que le otorgue el negocio.",
        "Encargado: gestiona la operación diaria según los permisos otorgados.",
        "Recepcionista: atiende la agenda, los clientes y la caja según los permisos otorgados.",
        "Profesional: atiende clientes y accede a su propio panel y perfil.",
      ],
      cierre: [
        "Cada usuario es responsable de proteger sus credenciales y de lo que se haga con su cuenta. Avisá de inmediato ante cualquier uso no autorizado.",
        "Los responsables del negocio administran las invitaciones, los permisos y las desvinculaciones de su equipo, y responden por esas decisiones.",
      ],
    },
    {
      titulo: "Invitaciones y desvinculaciones",
      parrafos: [
        "Las personas se incorporan a un negocio mediante un código de invitación, un código QR o un enlace generado por el negocio. Las invitaciones tienen un vencimiento y se usan una sola vez. Según el rol, la incorporación puede requerir aprobación del negocio.",
        "Cuando una persona se desvincula del negocio, o el negocio la desvincula, pierde de inmediato el acceso a la información de ese negocio. Su cuenta no se elimina cuando es el negocio quien la desvincula. Si la persona se desvincula por su cuenta y no tiene perfil profesional, su cuenta se elimina.",
        "Si tiene un perfil profesional, puede conservar su perfil independiente, sus reseñas y su portafolio según las reglas de la plataforma.",
        "Si no tiene perfil profesional ni otro negocio vinculado, necesitará una nueva invitación para acceder otra vez a un panel.",
      ],
    },
    {
      titulo: "Prueba gratuita y suscripciones",
      parrafos: [
        "Cada negocio nuevo tiene una prueba gratuita de 30 días desde su registro. La prueba es una sola por negocio: no se reinicia al agregar sucursales. No pedimos tarjeta para empezar y no hay cobros automáticos al terminar.",
        "Terminada la prueba, la suscripción se paga por mes y por sucursal activa. El precio vigente se informa en Configuración → Mi suscripción antes de pagar. Una sucursal agregada después se suma a la suscripción y se cobra en forma proporcional hasta el próximo vencimiento del negocio.",
        "Mientras no haya un medio de pago en línea habilitado, el pago se hace por transferencia a los datos que se muestran en Mi suscripción, y se acredita cuando Clippr lo confirma. Cada pago cubre el período mensual siguiente al vencimiento anterior.",
        "Si la suscripción vence sin pago, el negocio tiene 7 días de gracia en los que puede seguir usando Clippr con normalidad. Después, la cuenta pasa a modo solo lectura: se pueden ver todos los datos, pero no cargar, modificar ni borrar turnos, cobros u otra información, y la página pública no toma reservas. No se borra ningún dato; al acreditarse el pago, la cuenta vuelve a funcionar normalmente.",
        "Un cambio de precio se avisa con al menos 30 días de anticipación y rige desde la renovación siguiente. Clippr puede otorgar condiciones particulares (extensión de prueba, descuentos, precios especiales o uso sin cargo) a su criterio; quedan registradas.",
        "Las condiciones de cancelación y reembolso están en la Política de reembolsos y cancelaciones. La administración de la suscripción corresponde al propietario del negocio.",
      ],
    },
    {
      titulo: "Programa «Recomendá y ganá»",
      parrafos: [
        "Cualquier persona con cuenta en Clippr puede sumarse al programa y recomendar Clippr con su código o enlace personal. El código se ingresa al registrar el negocio; no se aceptan autorrecomendaciones.",
        "Quien participa recibe una comisión por cada pago de suscripción efectivamente cobrado a un negocio que recomendó: un porcentaje del importe efectivamente cobrado, descontando únicamente el costo real del medio de pago y los impuestos directamente aplicables, si corresponden; no se descuentan gastos operativos de Clippr y, si no hay descuentos, se calcula sobre el total abonado. El panel muestra el desglose de cada comisión. No hay comisión por períodos de prueba, negocios sin cargo, ni pagos pendientes, rechazados o anulados; una anulación o devolución descuenta la comisión correspondiente.",
        "El porcentaje depende de la categoría de quien participa y puede cambiar; un cambio solo afecta a los cobros futuros. Cada comisión queda retenida un plazo antes de estar disponible, y Clippr liquida una vez por mes por transferencia cuando el saldo disponible alcanza el mínimo vigente; lo inferior se acumula. Los plazos y el mínimo vigentes se informan en el panel Mis recomendaciones.",
        "Si quien recomendó se suma después al equipo del negocio que recomendó o pasa a ser su dueño, la recomendación queda en revisión y sus comisiones se retienen hasta que Clippr la confirme o la corrija. Clippr puede corregir recomendaciones y suspender participantes ante errores, fraude o abuso, con registro del motivo.",
        "Participar no crea relación laboral ni societaria con Clippr. Cada participante es responsable de sus obligaciones fiscales sobre lo que cobra y de que sus datos de cobro sean correctos.",
      ],
    },
    {
      titulo: "Uso razonable de la plataforma",
      parrafos: [
        "Las funciones anunciadas como ilimitadas deben usarse dentro de una actividad comercial legítima y razonable.",
        "Está prohibido:",
      ],
      lista: [
        "enviar spam o comunicaciones masivas no autorizadas;",
        "automatizar el uso de forma abusiva o cargar información de manera artificial;",
        "cometer fraude o suplantar identidades;",
        "extraer datos sin autorización;",
        "cualquier actividad que perjudique el funcionamiento o la seguridad de Clippr o de otros usuarios.",
      ],
    },
    {
      titulo: "Caja y operaciones comerciales",
      parrafos: [
        "Clippr proporciona herramientas de gestión y registro. No es un medio de pago ni presta servicios financieros, contables ni impositivos.",
        "Cada negocio es responsable de sus precios, cobros, señas, gastos, comisiones, liquidaciones, impuestos, relaciones laborales y atención a sus clientes.",
        "Los cálculos y los reportes dependen de la información que registra el negocio: revisalos antes de tomar decisiones.",
      ],
    },
    {
      titulo: "Reseñas y reputación",
      parrafos: [
        "Los clientes pueden dejar reseñas sobre su experiencia. Las reseñas legítimas permanecen asociadas al profesional y al establecimiento que corresponden, según las reglas implementadas en la plataforma, aunque el profesional cambie de negocio.",
        "Se pueden moderar o retirar las reseñas que incumplan estas reglas. Están prohibidas las reseñas falsas, manipuladas o fraudulentas, y las que contengan insultos, datos personales de terceros o contenido ilegal.",
        `Para pedir la revisión o la baja de una reseña, escribinos a ${CORREO_OFICIAL}.`,
      ],
    },
    {
      titulo: "Bolsa de trabajo",
      parrafos: [
        "Clippr facilita el contacto entre negocios y profesionales mediante ofertas laborales, postulaciones y alquiler de puestos.",
        "Clippr no actúa como empleador ni como intermediario laboral, ni garantiza contrataciones, acuerdos laborales o resultados económicos. Los acuerdos se celebran directamente entre las partes, que responden por su cumplimiento.",
      ],
    },
    {
      titulo: "Inteligencia artificial",
      parrafos: [
        "El Asesor IA y el Asistente Clippi ofrecen análisis, recomendaciones, respuestas y simulaciones con fines orientativos. Pueden contener errores o estar incompletos.",
        "No garantizan resultados económicos y no reemplazan el asesoramiento profesional, legal, contable o fiscal.",
      ],
    },
    {
      titulo: "Fichaje y asistencia",
      parrafos: [
        "El fichaje permite registrar la jornada de las personas del equipo. Cada negocio decide si lo usa y es responsable de cómo lo utiliza y de informar a su equipo.",
        "El propietario y los socios no usan el fichaje. El tratamiento de imágenes, ubicación y registros de asistencia se detalla en la Política de privacidad.",
      ],
    },
    {
      titulo: "Contenido e imágenes",
      parrafos: [
        "Conservás tus derechos sobre los contenidos que subís (fotos, logos, portafolios, textos).",
        "Nos autorizás a alojarlos, procesarlos y mostrarlos cuando sea necesario para prestar el servicio o para publicar los perfiles y páginas que vos habilitaste. Declarás que tenés derecho a subirlos.",
      ],
    },
    {
      titulo: "Disponibilidad del servicio",
      parrafos: [
        "Hacemos lo razonable para que Clippr esté disponible, pero pueden existir interrupciones por mantenimiento, actualizaciones, fallas técnicas o fallas de proveedores externos. No garantizamos un servicio ininterrumpido.",
      ],
    },
    {
      titulo: "Suspensión y cierre de cuentas",
      parrafos: [
        "Podemos suspender o cerrar cuentas por incumplimiento de estos términos, fraude, abuso, riesgos de seguridad o falta de pago, avisando cuando corresponda y respetando los derechos que la ley reconoce a los usuarios.",
        "Podés dejar de usar Clippr en cualquier momento. Qué pasa con tus datos está explicado en la Política de privacidad.",
      ],
    },
    {
      titulo: "Responsabilidad",
      parrafos: [
        "Clippr responde por los daños que le sean atribuibles en los términos de la ley aplicable. No respondemos por el uso que cada negocio haga de la plataforma, por la información que registra, ni por lo que ocurra entre un negocio y sus clientes, su equipo o terceros.",
        "Nada de lo dispuesto en estos términos excluye ni limita los derechos y las responsabilidades que la ley no permite limitar, en especial los derechos de los consumidores.",
      ],
    },
    {
      titulo: "Cambios en los términos",
      parrafos: [
        "Podemos actualizar estos documentos. Cada versión tiene fecha y número. Si el cambio es importante, te lo vamos a informar y, cuando corresponda, te vamos a pedir que lo aceptes de nuevo.",
        "Legislación aplicable: República Argentina. Para cualquier controversia son competentes los tribunales ordinarios que correspondan según la ley aplicable, sin perjuicio de los derechos que la ley reconoce a los consumidores.",
      ],
    },
    {
      titulo: "Contacto",
      parrafos: [`Escribinos a ${CORREO_OFICIAL}.`],
    },
  ],
};
