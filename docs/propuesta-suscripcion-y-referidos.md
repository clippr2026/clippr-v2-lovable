# Propuesta: suscripción mensual y programa «Recomendá y ganá» (versión 2)

Estado: **propuesta actualizada para aprobar**. No hay nada implementado ni modificado en producción.
Fecha: 14/12/2026.

Cambios respecto de la versión 1:
- decisiones incorporadas;
- control comercial por negocio;
- panel de administración en 7 secciones;
- proveedor de pagos intercambiable;
- facturación electrónica contemplada;
- registro de referidores independientes;
- nuevo orden de etapas.

---

## 1. Lo que existe hoy

| Pieza | Estado actual | Qué pasa con la propuesta |
|---|---|---|
| **«Quiero ser embajador»** (Empezar → Crear cuenta) | Ya crea una cuenta **sin negocio ni equipo**, con confirmación por correo. Al ingresar muestra «Muy pronto vas a poder recomendar Clippr». | Es la puerta de entrada del referidor independiente. Esa pantalla pasa a ser su panel. |
| Configuración → **Mi suscripción** | Prueba de 30 días desde el alta del negocio y un precio **viejo y fijo en el código** ($10.000 + $3.500 por profesional + $8.000 por sucursal). | Pasa a leer precio, estado y condiciones de la base. Se mantiene el diseño. |
| Cobro de la suscripción | No hay proveedor de pagos conectado ni cobros guardados. | Se conecta mediante una capa intercambiable (sección 5). |
| **Panel Clippr** (`/clippr`) | Solo consultas y moderación. Acceso exclusivo de los administradores de la plataforma, separado de Auro Stylo. | Se amplía a las 7 secciones de la sección 6. |

---

## 2. Decisiones

**Confirmadas por vos:**

| # | Tema | Decisión |
|---|---|---|
| 1 | Proveedor de pagos | Pendiente. La arquitectura **no depende** de Mercado Pago (sección 5). |
| 2 | Condición fiscal | Pendiente con el contador. Se contempla la facturación electrónica. |
| 4 | Prueba gratuita | 30 días **por negocio**. No se reinicia al agregar sucursales. |
| 5 | Sucursal adicional | Terminada la prueba, cobro proporcional hasta el próximo vencimiento general del negocio. |
| 6 | Cambio de precio | Aviso con 30 días de anticipación. Rige desde la renovación siguiente. |
| 9 | Quién recomienda | Cualquier persona, incluso dueños, profesionales y quienes no tienen negocio. 10% por defecto. El 20% de influencer solo lo asignás vos. |
| 10 | Cambio de porcentaje | Solo afecta cobros futuros. |
| 11 | Código y fraude | Se ingresa solo durante el registro. Se bloquean autorreferidos. Solo vos corregís una atribución, y queda registrada. |
| 12 | Atribución | Al negocio completo, con sus sucursales actuales y futuras. Se conserva si cancela y vuelve. |
| 13 | Auro Stylo | Exenta mediante la configuración comercial general, como cualquier otro negocio al que se lo otorgues. Sin excepciones en el código. |

**Valores recomendados, todavía a confirmar.** Todos son configurables y se cargan como valores iniciales:

| # | Tema | Valor recomendado |
|---|---|---|
| 3 | Pago vencido | 7 días de gracia. Después, **modo solo lectura**: se ven los datos, no se opera y no se borra nada. |
| 7 | Retención de comisiones | 30 días desde cada cobro aprobado. |
| 8 | Liquidaciones | Día 10 de cada mes, por transferencia, con un mínimo de $10.000. Lo inferior se acumula. Requisitos fiscales del referidor pendientes. |

---

## 3. Principios de diseño

1. **Un único sistema de recomendaciones.** Una sola tabla de referidores. «Común» e «Influencer» son categorías con porcentaje editable. Cada referidor puede tener además un **porcentaje individual**.
2. **Nada fijo en el código.** Importes, porcentajes, plazos y condiciones se guardan en la base y se editan desde tu panel. Un cambio vale desde su fecha de vigencia y no reescribe el pasado.
3. **Movimientos compensatorios.** Ningún cobro, devolución o comisión se borra ni se edita:
   - una devolución, total o parcial, genera un movimiento negativo enlazado al original;
   - lo mismo vale para las comisiones;
   - es el mismo criterio que ya usa Clippr en anulaciones y correcciones de ventas.
4. **Historial comercial auditado.** Cada acción tuya queda registrada con quién, cuándo, valor anterior, valor nuevo y motivo. Incluye cambios de precio, regalos, descuentos, porcentajes y atribuciones.
5. **Seguridad en el servidor.** El dinero se calcula en funciones seguras de la base, con permisos por fila. Cada referidor ve solo lo suyo y cada negocio solo su suscripción. Solo los administradores de la plataforma ven el panel Clippr.
6. **Mismo diseño de Clippr:** mismos componentes, modo claro y oscuro, adaptado a celulares.
7. **General.** Todo negocio y sucursal, actual o futuro, recibe el mismo tratamiento en forma automática.

---

## 4. Modelo de datos

```
CONFIGURACIÓN COMERCIAL (con historial y fecha de vigencia)
 precio por sucursal · días de prueba · días de gracia · retención
 · mínimo y día de liquidación · % por categoría · aviso de cambio de precio

CONDICIONES COMERCIALES POR NEGOCIO (las otorgás vos, con vigencia y motivo)
 ├─ sin cargo temporal (desde/hasta) o permanente   ← Auro Stylo: permanente
 ├─ extensión de prueba (+N días)
 ├─ descuento (% o monto fijo, por N meses o sin fin)
 └─ precio especial por sucursal
 → para cada cobro, el sistema elige la condición vigente según una
   prioridad fija y documentada, y guarda cuál aplicó

SUSCRIPCIÓN DEL NEGOCIO                 SUCURSALES SUSCRIPTAS
 estado: prueba · activa · gracia ·      una fila por sucursal (alta y baja),
 solo_lectura · cancelada                para cobrar proporcional al agregar
 vencimiento general del negocio

COBROS (independientes del proveedor)
 bruto · descuento · impuestos incluidos · costo del medio de pago · NETO
 estado: aprobado · pendiente · rechazado
 devolución = nuevo cobro negativo enlazado (nunca se edita el original)
 identificador único del proveedor → un aviso repetido no duplica

COMPROBANTES FISCALES (preparado para facturación electrónica)
 un comprobante por cobro y una nota de crédito por devolución

REFERIDORES (una sola tabla)
 cuenta de Clippr (con o sin negocio) · categoría · % individual opcional
 · código y enlace únicos · estado · datos de cobro (acceso restringido)

ATRIBUCIONES  negocio → referidor; se fija en el registro y se conserva
              si el negocio cancela y vuelve

COMISIONES (movimientos)
 por cada cobro aprobado: NETO × % vigente (se guarda el % usado)
 por cada devolución: movimiento negativo enlazado
 pendiente → disponible (a los N días) → liquidada

LIQUIDACIONES  mensuales por referidor: preparada → pagada (fecha, medio, comprobante)

HISTORIAL COMERCIAL  registro de cada acción administrativa
```

**Ejemplo con valores supuestos:** $30.000 cobrados, IVA incluido de 21% y 5% de costo del medio de pago.

| Concepto | Importe |
|---|---|
| Neto | $23.293,39 |
| Comisión al 10% | $2.329,34 por mes y por sucursal |
| Comisión al 20% | $4.658,68 por mes y por sucursal |

Si el negocio tiene un descuento, la comisión se calcula sobre lo **efectivamente cobrado**. Un negocio sin cargo no genera comisión.

---

## 5. Proveedor de pagos y facturación intercambiables

- La lógica de Clippr usa **siempre los mismos cobros y estados**, sin importar quién cobra.
- Cada proveedor (Mercado Pago, otro procesador, o incluso un **cobro manual** que registrás vos) es un adaptador que traduce sus avisos a esos estados.
- Cambiar o sumar un proveedor no toca suscripciones, comisiones ni liquidaciones.
- La **facturación electrónica** funciona igual: es un adaptador que emite el comprobante y la nota de crédito. Se conecta cuando el contador defina la condición fiscal.
- Mientras no haya proveedor, el **cobro manual** permite empezar a vender y probar todo el circuito: vos registrás el pago, por ejemplo una transferencia, desde el panel.

---

## 6. Panel de administración Clippr

Mismo estilo de Clippr, en claro y oscuro, adaptado al celular. Secciones:

| Sección | Contenido |
|---|---|
| **Inicio** | Resumen: negocios, sucursales, en prueba, activos, en gracia, en solo lectura, ingresos del mes, comisiones a pagar. |
| **Negocios** | Negocios, sucursales y usuarios. Ficha de cada negocio con su **control comercial**: sin cargo temporal o permanente, extender la prueba, descuento, precio especial y su historial. |
| **Suscripciones** | Estados, vencimientos, cobros, devoluciones y registro de cobro manual. |
| **Ingresos** | Facturado bruto, impuestos, costos de medios de pago, neto, comisiones e **ingreso neto de Clippr** por mes. |
| **Referidores** | Todos, con filtros (comunes e influencers). Autorizar influencer (20%), porcentaje individual, suspender, ver referidos y saldos. Corregir atribuciones con motivo obligatorio. |
| **Liquidaciones** | Preparar el mes, revisar, marcar como pagada con comprobante, historial. |
| **Configuración** | Precio por sucursal con fecha de vigencia y aviso, días de prueba y de gracia, porcentajes por categoría, retención, mínimo y día de liquidación. **Historial de cambios comerciales.** |

---

## 7. Flujo completo del referidor independiente

Es para quien no tiene barbería ni pertenece a un equipo: por ejemplo, un influencer. No crea ningún negocio ficticio.

**Paso 1 · Entrada.** Llega a myclippr.com → **Empezar** → «Quiero ser embajador». La opción ya existe. También puede entrar directo por myclippr.com/recomenda.

**Paso 2 · Crear cuenta.** Pantalla de alta actual, en su variante de embajador:
- nombre, correo y contraseña;
- aceptación de los Términos, la Privacidad y las **Condiciones del programa** (texto nuevo);
- no se le pide negocio, sucursal ni equipo.

**Paso 3 · Confirmar el correo.** Llega el correo de confirmación de siempre. Después inicia sesión.

**Paso 4 · Activación.** El primer ingreso lo lleva a su panel (reemplaza el «Muy pronto»). Completa:
- nombre y apellido y teléfono, que sirven también para el control de autorreferidos;
- **datos de cobro** (titular, CBU o alias, y datos fiscales si el contador los exige). Recién se le piden cuando tenga saldo para liquidar, para no frenar el alta.

Queda **activo** como referidor común al porcentaje por defecto. Se le genera un código único y su enlace, por ejemplo `myclippr.com/r/JUAN-4F7`.

**Paso 5 · Compartir.** Desde el panel copia o comparte el código o el enlace, por ejemplo por WhatsApp o en redes.

**Paso 6 · Un negocio se registra con su enlace.**
1. El enlace guarda el código durante un plazo configurable mientras la persona decide.
2. En el alta del negocio se muestra «Te recomendó: Juan». Si llegó sin enlace, puede escribir el código en «¿Te recomendó alguien?».
3. **Controles antifraude:**
   - el código no vale si el negocio es de la misma cuenta, correo o teléfono que el referidor;
   - tampoco vale si el referidor ya integra ese negocio;
   - en esos casos se registra el negocio sin atribución y queda constancia.
4. La atribución queda fija **al negocio completo**. Después del registro ya no se puede agregar ni cambiar un código, salvo que lo corrijas vos con motivo.

**Paso 7 · Seguimiento en su panel.**
- Ve el negocio «En prueba», sin comisión.
- Cuando paga, pasa a «Activo» y se genera la comisión «Pendiente».
- A los 30 días desde el cobro pasa a «Disponible».
- Si hay una devolución, ve el ajuste negativo enlazado.
- Si el negocio cancela, pasa a «Inactivo». Si vuelve, se reactiva con la misma atribución.

**Paso 8 · Liquidación.** El día 10 se prepara la liquidación de quien tenga $10.000 o más disponible. Lo que no llega al mínimo se acumula. Vos la revisás, transferís y la marcás como pagada con comprobante. Él la ve en «Historial de liquidaciones».

**Paso 9 · Influencer.** Desde Panel Clippr → Referidores lo pasás a Influencer (20%) o le asignás un porcentaje individual. Queda en el historial comercial. En su panel ve el nuevo porcentaje, que vale para los cobros futuros.

**Dueños y profesionales que ya usan Clippr** entran al programa desde el menú de su cuenta → «Recomendá y ganá». Aceptan las condiciones y usan el mismo panel con la misma cuenta. Hay un solo perfil de referidor por persona.

**Panel del referidor** (claro y oscuro, adaptado al celular):

```
┌─────────────────────────────────────────┐
│  Recomendá y ganá          Común · 10%   │
│  Tu código:  JUAN-4F7      [Copiar]      │
│  myclippr.com/r/JUAN-4F7   [Compartir]   │
├─────────────┬─────────────┬─────────────┤
│ Pendiente   │ Disponible  │ Liquidado   │
│ $4.658      │ $2.329      │ $18.600     │
├─────────────┴─────────────┴─────────────┤
│ Tus recomendados                         │
│  Barbería Sur · 2 sucursales · Activo    │
│  Estudio Uno · 1 sucursal · En prueba    │
│  Corte Fino · 1 sucursal · Inactivo      │
├─────────────────────────────────────────┤
│ Detalle de comisiones               >    │
│ Historial de liquidaciones          >    │
│ Mis datos de cobro                  >    │
└─────────────────────────────────────────┘
```

---

## 8. Etapas, en el orden que sugeriste

Cada etapa sigue el mismo circuito:
1. Se prueba en el entorno aislado.
2. Respaldo verificado.
3. Tu autorización.
4. Se publica.

| Etapa | Contenido | Se puede hacer ya |
|---|---|---|
| **1. Referidores** | Registro independiente (completa el «embajador» existente) y entrada desde cuentas existentes. Código y enlace, atribución en el registro de negocios, antifraude. Panel del referidor (recomendados y estados, todavía sin importes). Panel Clippr → Referidores (influencer, % individual, corrección de atribución) e historial comercial. | Sí |
| **2. Configuración y control comercial** | Configuración comercial. Suscripción por negocio y sucursales con prueba de 30 días, gracia y solo lectura. Condiciones por negocio (sin cargo, prueba extendida, descuento, precio especial). Auro Stylo exenta desde el panel. «Mi suscripción» con el modelo nuevo. Panel → Inicio, Negocios, Configuración. | Sí |
| **3. Cobros** | Cobros independientes del proveedor, **cobro manual** primero, devoluciones compensatorias, proporcional por sucursal, aviso de cambio de precio. Panel → Suscripciones e Ingresos. El adaptador del proveedor real y la facturación electrónica se suman cuando estén definidos. | Sí (con cobro manual) |
| **4. Comisiones y liquidaciones** | Comisiones sobre cobros aprobados, retención, ajustes por devolución, liquidación mensual, datos de cobro e historial. | Después de la 3 |
| **5. Legales y cierre** | Condiciones del programa, Términos y Reembolsos (para revisar con un profesional). Prueba completa en la copia y en producción. | Al final |

---

## 9. Lo que falta definir

- **Proveedor de pagos** (1) y **condición fiscal y facturación** (2): no frenan las etapas 1 a 3, gracias al cobro manual.
- **Gracia, retención y liquidación** (3, 7, 8): se cargan con los valores recomendados y se pueden cambiar desde el panel.
- **Nombre visible del programa:** el alta actual dice «Embajador». Propongo que el programa se llame «Recomendá y ganá» y la persona «Referidor». ¿O mantenemos «Embajador»?
- **Un referidor independiente que después quiere abrir su propio negocio:** hoy una cuenta de embajador no puede crear un negocio. Propongo permitirlo. Ese negocio nunca podrá quedar atribuido a sí mismo.

---

## 10. Definiciones del 14/12 y maqueta visual

**Nombres.** La persona es **Embajador Clippr** y el programa es **«Recomendá y ganá»**. Hay dos categorías del mismo sistema:
- **Embajador común:** 10% sobre el neto.
- **Influencer:** 20% sobre el neto, autorizado solo por vos.

**Un perfil de embajador por persona.**
- Va atado a la cuenta de Clippr, no al negocio ni al rol. Cualquier usuario se suma sin crear otra cuenta, y la base impide un segundo perfil para la misma cuenta.
- Si un embajador independiente después crea su negocio o se suma a un equipo, conserva su código, sus referidos, su historial y sus comisiones. Hoy una cuenta de embajador no puede crear un negocio: se habilita.
- **Independiente de roles y permisos.** Ser embajador no da ni quita ningún permiso operativo dentro de un negocio. Un dueño, un profesional o una persona sin negocio ven solo su propio panel de embajador.
- **Autorreferidos bloqueados:**
  - un negocio no puede quedar atribuido a quien es su dueño o integra su equipo;
  - tampoco a quien comparte su correo o su teléfono.

**Un solo panel, tres accesos** (el mismo componente en los tres, sin duplicar):
1. **Registro público:** Empezar → «Quiero ser embajador». Al ingresar, el panel ocupa la pantalla de bienvenida.
2. **Propietarios:** Configuración → Sistema → «Recomendá y ganá».
3. **Profesionales:** Mi Panel → pestaña «Recomendá y ganá».

**Maqueta.** Se armó con los componentes reales de Clippr en la copia local y después se deshizo. Las capturas de celular, en claro y oscuro, están en `docs/maqueta-embajador/`.

| Archivo | Qué muestra |
|---|---|
| 01 | Acceso en Configuración. |
| 02 | Pantalla «Sumate como Embajador Clippr» para quien todavía no es embajador. |
| 03 y 04 | Panel en modo claro y oscuro. |
| 05 | Detalle de comisiones, con un ajuste por devolución. |
| 06 | Acceso en Mi Panel del profesional. |
| 07 | Registro público actual. |
| 08 | Panel del embajador independiente. |

Los datos de las capturas son de ejemplo.

## 11. Garantías de la etapa 1 (pedido del 14/12)

| Requisito | Cómo se asegura |
|---|---|
| Un único perfil de embajador por usuario | La base guarda el perfil atado a la cuenta, con una sola fila permitida por usuario. No depende del rol, del negocio ni de la sucursal. Sumarse otra vez abre el mismo perfil. |
| Común 10% · Influencer 20% | Son categorías en la base con su porcentaje. Solo los administradores de la plataforma pueden pasar a alguien a Influencer o darle un porcentaje individual. La función lo verifica en el servidor y deja registro en el historial comercial. |
| Porcentajes configurables | Se editan desde el panel Clippr. Cada comisión guarda el porcentaje con el que se calculó, así que un cambio vale solo para cobros futuros. |
| Desglose de cada comisión | Importe cobrado (o devuelto), IVA incluido, costo del medio de pago, neto, porcentaje aplicado y comisión. Capturas 09 y 10. |
| Sin acceso a datos de los negocios recomendados | El embajador no queda vinculado al negocio recomendado: no es integrante, no tiene rol ni permisos ahí. Su panel lee solo de funciones propias, que devuelven nombre comercial, cantidad de sucursales, estado de la suscripción y sus comisiones. Nunca devuelven clientes, turnos, ventas, caja, equipo ni facturación del negocio. |
| Datos bancarios privados | Van en una tabla aparte. Solo el titular puede verlos y actualizarlos, siempre con la sesión iniciada. El administrador los ve únicamente al liquidar. En la pantalla se muestran enmascarados (por ejemplo, alias o CBU con solo los últimos 4 dígitos). |
| Sin permisos operativos nuevos | Ser embajador no cambia el rol ni los permisos de Equipo. El panel no habilita ninguna sección del negocio. |
| Sin duplicar | Un solo componente de panel, usado en el registro público, en Configuración y en Mi Panel. Mismas tarjetas, ventanas y botones de Clippr. |

**Pendiente de confirmar** (no frena la etapa 1, que no mueve dinero): plazos de gracia, retención y liquidación, y montos mínimos.
