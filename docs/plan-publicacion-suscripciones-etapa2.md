# Plan de publicación: Embajadores (etapa 1) + Suscripciones (etapa 2)

Rama local `suscripcion-etapa2`, que incluye la etapa 1 de Embajadores y está al día con `main`. Nada está publicado todavía.

## Situación en producción (consulta de solo lectura del 16/12)

- Hay **un solo negocio**: Auro Stylo, con 2 sucursales y alta el 16/05/2026.
- Como su prueba terminó hace meses, sin una condición propia quedaría en **«Solo lectura»** y con el aviso rojo. Por eso se marca **«Sin cargo» antes** de publicar las pantallas.
- Ninguna de las dos migraciones está aplicada.

## Pasos (cada uno se autoriza por separado si querés)

| # | Paso | Detalle |
|---|---|---|
| 1 | Respaldo | Se usa el **respaldo automático del día**, confirmado en la nube. No se hace respaldo manual. |
| 2 | Migración Embajadores | `20261214100000_embajadores_etapa1.sql`. Agrega tablas y funciones nuevas, más un aviso de revisión al sumarse integrantes o cambiar el dueño. |
| 3 | Migración Suscripciones | `20261216170000_suscripciones_etapa2.sql`. Agrega tablas y funciones nuevas. No modifica datos existentes. |
| 4 | Auro Stylo sin cargo | Se registra con la misma acción del panel, a nombre de la cuenta de Clippr, con el motivo «Negocio del dueño de Clippr». Queda en el historial. |
| 5 | Verificación en la base | Auro Stylo figura «Sin cargo». Un usuario común no puede usar las funciones del panel. Turnos, cobros y registros siguen iguales. |
| 6 | Publicar la app | Se une la rama a `main` y se sube. Vercel despliega. |
| 7 | Verificación final | La entrás vos: Panel Clippr → Negocios, y Mi suscripción de Auro Stylo. |

## Riesgos

- **Bajo para los datos:** las dos migraciones solo **agregan**. No modifican ni borran nada existente.
- **Registro de negocios nuevos:** la etapa 1 agrega la atribución por código de embajador al registrarse. Está probada en la copia, pero la prueba real sigue pendiente («Prueba Registro Clippr 1»).
- **Solo lectura:** se muestra, pero **no bloquea** nada todavía. Ninguna barbería puede quedar trabada por esta publicación.

## Cómo se revierte

- **App:** se vuelve a la versión anterior en Vercel o se revierte el commit.
- **Base:** se eliminan las tablas y funciones nuevas de las dos migraciones. No tocan las existentes, así que no se pierde nada previo.
- **Auro Stylo sin cargo:** se quita desde el panel, con motivo.
