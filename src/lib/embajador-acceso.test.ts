import { describe, expect, it } from "vitest";
import { accesoEmbajador } from "./embajador";

describe("acceso a Recomendá y ganá", () => {
  it("propietario y administración general entran por Configuración", () => {
    expect(accesoEmbajador({ role: "owner" })).toBe("configuracion");
    expect(accesoEmbajador({ role: "admin_general" })).toBe("configuracion");
    expect(accesoEmbajador({ role: null })).toBe("configuracion");
  });
  it("cualquier rol con el permiso de Configuración entra por Configuración", () => {
    expect(accesoEmbajador({ role: "admin_local", permissions: { configuracion: true } })).toBe("configuracion");
  });
  it("profesionales y cuentas con perfil de barbero entran por Mi Panel", () => {
    expect(accesoEmbajador({ role: "profesional" })).toBe("mi_panel");
    expect(accesoEmbajador({ role: "recepcion", employeeId: "e1" })).toBe("mi_panel");
  });
  it("cualquier otra cuenta entra desde el menú de su cuenta", () => {
    expect(accesoEmbajador({ role: "recepcion", permissions: { caja: true } })).toBe("menu");
    expect(accesoEmbajador({ role: "admin_local", permissions: { configuracion: false } })).toBe("menu");
    expect(accesoEmbajador({ role: "un_rol_nuevo" })).toBe("menu");
  });
});
