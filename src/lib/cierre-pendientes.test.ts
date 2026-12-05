import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const readSrc = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../../", rel), "utf8");

// Caso real 31/10/2026: una venta de $20.000 cargada como "pago pendiente"
// (payments.status='pendiente', method guardado = transfer, collected_amount=0)
// aparecía como "Cobrado / Transferencia" y se sumaba al dinero en banco
// esperado del cierre.
describe("Revisar cierre: las ventas pendientes/parciales no suman", () => {
  const src = readSrc("src/lib/caja-cierre.ts");

  it("el snapshot del cierre separa las ventas pendientes/parciales y solo suma las que entraron a caja", () => {
    expect(src).toContain("const payments = allPayments.filter((p) => isCountableCajaPayment(p.status) && !cuentaPorCobros(p, viaCobros));");
    expect(src).toContain("const pagosPendientes = allPayments.filter((p) => !isCountableCajaPayment(p.status))");
  });

  it("lo cobrado de pendientes entra por su medio, el día en que se cobró, y alimenta el esperado", () => {
    expect(src).toContain('.from("payment_collections")');
    expect(src).toContain("collections: snapshot.cobranzasSnapshot.map");
  });

  it("el detalle del cierre las muestra con su estado y sin medio de pago", () => {
    expect(src).toContain("cobrosPendientesSnapshot");
    const ui = readSrc("src/routes/cash-register.tsx");
    expect(ui).toContain("Pago pendiente");
    expect(ui).toContain("cobrosPendientes={snapshot.cobrosPendientesSnapshot}");
  });
});

describe("Cerrar un día desde Historial: paso previo de salidas y puntualidad", () => {
  const ui = readSrc("src/routes/cash-register.tsx");
  const step = readSrc("src/components/cash-register/cierre-prerequisitos-step.tsx");

  it("después de revisar, «Confirmar cierre» cierra la caja directo (sin otra pantalla de confirmación)", () => {
    expect(ui).toContain("onClick={() => setPrereqStep(true)}");
    expect(ui).toContain("<CierrePrerequisitosStep");
    expect(ui).toContain("onContinue={confirmar}");
    expect(ui).toContain("onContinue={confirmarCierre}");
    expect(ui).toContain('toast.success("Caja cerrada correctamente");');
  });

  it("la puntualidad se confirma siempre al cerrar (solo se saltea antes del corte) y 'Continuar' exige resolver todo", () => {
    // nunca se cierra solo: el paso se muestra siempre y el cierre lo confirma el botón
    expect(step).toContain('setDecided("mostrar");');
    expect(step).toContain("Confirmar cierre");
    expect(step).toContain("if (await continuarPanel.current()) await onContinue();");
    expect(step).toContain("<SalidasPendientesPanel");
    expect(step).toContain("<PresentismoRevisionPanel");
    // entrada y salida en el mismo módulo: la salida de cada profesional va en su fila
    expect(step).toContain("showSalida");
    expect(step).toContain("Validar asistencia");
    // las salidas son opcionales: solo bloquean las entradas y ausencias sin confirmar
    expect(step).toContain("const pendientes = presentismoPending?.length ?? 0;");
    const panel = readSrc("src/components/professionals/presentismo-revision-panel.tsx");
    expect(panel).toContain("onSalidasPendingChange?.([]);");
    expect(panel).toContain("listo: Boolean(row.confirmation)");
    // la penalización por tardanza se decide al continuar
    expect(panel).toContain("¿Aplicar penalización por tardanza?");
  });
});
