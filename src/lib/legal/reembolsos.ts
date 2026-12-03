import { CORREO_OFICIAL, type DocumentoLegal } from "./tipos";

export const REEMBOLSOS: DocumentoLegal = {
  clave: "reembolsos",
  titulo: "Reembolsos y cancelaciones",
  descripcion: "Cómo cancelar tu suscripción a Clippr y cuándo corresponde una devolución.",
  version: "0.1-borrador",
  actualizado: "2 de diciembre de 2026",
  secciones: [
    {
      titulo: "Alcance",
      parrafos: [
        "Esta política corresponde únicamente a las suscripciones y servicios contratados directamente con Clippr.",
        "Los pagos por cortes, servicios físicos, reservas y señas corresponden al negocio que presta el servicio: los reclamos sobre eso se hacen directamente al negocio.",
      ],
    },
    {
      titulo: "Prueba gratuita",
      parrafos: [
        "Clippr ofrece 30 días de prueba gratuita. La propuesta es no generar cobros automáticos al finalizar la prueba sin tu autorización.",
        "PENDIENTE: confirmar esta condición comercial antes de publicar.",
      ],
    },
    {
      titulo: "Cancelación de la suscripción",
      parrafos: [
        "El propietario del negocio puede cancelar la renovación de su suscripción desde Mi suscripción, en cualquier momento y sin hablar antes con soporte.",
        "Cancelar detiene las próximas renovaciones y permite seguir usando el servicio hasta el final del período ya pagado. No elimina la cuenta ni sus datos automáticamente. Te enviamos una confirmación de la cancelación.",
      ],
    },
    {
      titulo: "Reembolsos",
      parrafos: [
        "Por el momento no hay una garantía comercial adicional de devolución. Igualmente se analizan estos casos:",
      ],
      lista: [
        "cobros duplicados;",
        "importes incorrectos;",
        "cobros posteriores a una cancelación confirmada;",
        "fallas graves atribuibles a Clippr;",
        "los derechos de arrepentimiento y de devolución que establece la legislación aplicable.",
      ],
      cierre: [
        "Nuestras condiciones comerciales no limitan los derechos obligatorios que la ley te reconoce.",
        "PENDIENTE: confirmar con asesoramiento legal los plazos y el procedimiento del derecho de arrepentimiento para servicios contratados a distancia.",
      ],
    },
    {
      titulo: "Solicitud de devolución",
      parrafos: [
        "Podés pedir un reembolso desde Mi suscripción (también te ayuda Clippi, que puede pasarte con una persona de soporte). Cada solicitud recibe una referencia para identificarla y consultar su estado en Mi suscripción.",
        "Nunca te vamos a pedir el número completo de tu tarjeta, contraseñas ni códigos de seguridad.",
      ],
    },
    {
      titulo: "Procesamiento de devoluciones",
      parrafos: [
        "Las devoluciones aprobadas se realizan mediante el proveedor de pagos correspondiente, preferentemente al medio de pago original. Te avisamos cuando la devolución fue iniciada.",
        "Los tiempos de acreditación dependen del proveedor de pagos y de tu entidad financiera.",
        "PENDIENTE: todavía no hay un proveedor de pagos definido; esta sección se completa cuando lo esté.",
      ],
    },
    {
      titulo: "Contacto",
      parrafos: [`Escribinos a ${CORREO_OFICIAL}.`],
    },
  ],
};
