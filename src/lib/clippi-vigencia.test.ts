import { describe, expect, it } from "vitest";
import { DERIVADO, chatVigente, consultaVisible } from "./clippi-vigencia";

const H = 60 * 60 * 1000;
const clippi = [{ de: "yo" }, { de: "clippi" }];
const conAsesor = [...clippi, { de: "asesor" }];

describe("cuánto dura el chat de Clippi", () => {
  const M = 60 * 1000;
  it("solo con Clippi dura 30 minutos desde que se leyó", () => {
    expect(chatVigente({ fecha: 0, mensajes: clippi }, 30 * M - 1)).toBe(true);
    expect(chatVigente({ fecha: 0, mensajes: clippi }, 30 * M)).toBe(false);
    // Leída más tarde: cuenta desde la lectura.
    expect(chatVigente({ fecha: 0, leida: 20 * M, mensajes: clippi }, 45 * M)).toBe(true);
  });

  it("con mensajes sin leer no se borra", () => {
    expect(chatVigente({ fecha: 0, mensajes: clippi, sinLeer: true }, 500 * H)).toBe(true);
  });

  it("derivada a soporte se conserva hasta resolverse", () => {
    expect(chatVigente({ fecha: 0, mensajes: clippi, esperando: true }, 500 * H)).toBe(true);
    expect(chatVigente({ fecha: 0, mensajes: conAsesor }, 500 * H)).toBe(true);
    expect(chatVigente({ fecha: 0, mensajes: [{ de: "clippi", texto: DERIVADO }] }, 500 * H)).toBe(true);
  });

  it("resuelta, dura 24 horas desde que se leyó la última respuesta", () => {
    expect(chatVigente({ fecha: 0, leida: H, mensajes: conAsesor, resuelta: true }, 25 * H - 1)).toBe(true);
    expect(chatVigente({ fecha: 0, leida: H, mensajes: conAsesor, resuelta: true }, 25 * H)).toBe(false);
  });

  it("la consulta contestada y vencida deja de mostrarse", () => {
    expect(consultaVisible({ estado: "respondida", sin_leer: 0 }, [])).toBe(false);
    expect(consultaVisible({ estado: "respondida", sin_leer: 0 }, conAsesor)).toBe(true);
    expect(consultaVisible({ estado: "respondida", sin_leer: 1 }, [])).toBe(true);
    expect(consultaVisible({ estado: "abierta", sin_leer: 0 }, [])).toBe(true);
    expect(consultaVisible({ estado: "cerrada", sin_leer: 0 }, conAsesor)).toBe(false);
  });
});

describe("cuándo el chat está derivado", () => {
  const abierta = { estado: "abierta", sin_leer: 0 };

  it("solo si la conversación lo dice", () => {
    expect(consultaVisible(abierta, [{ de: "yo", texto: "Cambiar los horarios" }, { de: "clippi", texto: "Están en Configuración." }])).toBe(false);
    expect(consultaVisible(abierta, [{ de: "yo", texto: "Quiero un asesor" }, { de: "clippi", texto: DERIVADO }])).toBe(true);
  });

  it("que la persona escriba esa frase no alcanza", () => {
    expect(consultaVisible(abierta, [{ de: "yo", texto: DERIVADO }])).toBe(false);
  });
});
