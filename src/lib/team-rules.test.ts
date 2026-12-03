import { describe, expect, it } from "vitest";
import { motivoRechazo, nivelDe, permisosSegunRol, puedeCambiarClave } from "../../supabase/functions/_shared/team-rules";

const objetivo = (role: string, extra = {}) => ({ role, esDueno: false, esUnoMismo: false, ...extra });

describe("nivelDe", () => {
  it("reconoce dueño, socio y administrador con permiso de equipo", () => {
    expect(nivelDe(true, null)).toBe("propietario");
    expect(nivelDe(false, { role: "socio", status: "active" })).toBe("socio");
    expect(nivelDe(false, { role: "admin_local", permissions: { equipo: true } })).toBe("administrador");
  });
  it("sin permiso, profesional o acceso suspendido no administra", () => {
    expect(nivelDe(false, { role: "admin_local", permissions: { equipo: false } })).toBe("ninguno");
    expect(nivelDe(false, { role: "recepcionista", permissions: {} })).toBe("ninguno");
    expect(nivelDe(false, { role: "profesional", permissions: { equipo: true } })).toBe("ninguno");
    expect(nivelDe(false, { role: "socio", status: "suspended" })).toBe("ninguno");
  });
});

describe("motivoRechazo", () => {
  it("el propietario puede todo", () => {
    expect(motivoRechazo({ nivel: "propietario", objetivo: objetivo("admin_local"), rolNuevo: "socio" })).toBeNull();
    expect(motivoRechazo({ nivel: "propietario", objetivo: objetivo("socio"), rolNuevo: "admin_local" })).toBeNull();
  });
  it("el rol Propietario no se asigna ni se quita, ni siquiera el propietario", () => {
    expect(motivoRechazo({ nivel: "propietario", objetivo: objetivo("socio"), rolNuevo: "admin_general" })).not.toBeNull();
    expect(motivoRechazo({ nivel: "propietario", objetivo: null, rolNuevo: "admin_general" })).not.toBeNull();
    expect(motivoRechazo({ nivel: "propietario", objetivo: objetivo("admin_general"), rolNuevo: "socio" })).not.toBeNull();
    expect(motivoRechazo({ nivel: "propietario", objetivo: objetivo("admin_general"), rolNuevo: "admin_general" })).toBeNull();
  });
  it("solo el propietario asigna o modifica el rol Socio", () => {
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("admin_local"), rolNuevo: "socio", permisosPropios: {} })).not.toBeNull();
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("socio"), rolNuevo: "admin_local", permisosPropios: {} })).not.toBeNull();
    expect(motivoRechazo({ nivel: "socio", objetivo: null, rolNuevo: "socio" })).not.toBeNull();
  });
  it("nadie salvo el propietario cambia su propio rol o permisos", () => {
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("socio", { esUnoMismo: true }), rolNuevo: "socio" })).not.toBeNull();
    expect(motivoRechazo({ nivel: "administrador", objetivo: objetivo("admin_local", { esUnoMismo: true }), rolNuevo: "admin_local", permisosPropios: { equipo: true } })).not.toBeNull();
  });
  it("un socio asigna encargado o recepcionista sin dar permisos que no tiene", () => {
    const propios = { agenda: true, clientes: true, caja_cobro: true };
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("admin_local"), rolNuevo: "admin_local", permisosNuevos: { agenda: true }, permisosPropios: propios })).toBeNull();
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("admin_local"), rolNuevo: "admin_local", permisosNuevos: { configuracion: true }, permisosPropios: propios })).not.toBeNull();
  });
  it("un socio no toca al propietario ni crea otro", () => {
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("profesional", { esDueno: true }) })).not.toBeNull();
    expect(motivoRechazo({ nivel: "socio", objetivo: objetivo("admin_general") })).not.toBeNull();
    expect(motivoRechazo({ nivel: "socio", objetivo: null, rolNuevo: "admin_general" })).not.toBeNull();
  });
  it("un administrador solo gestiona profesionales y sin sumar permisos", () => {
    const base = { nivel: "administrador" as const, permisosPropios: { equipo: true, agenda: true } };
    expect(motivoRechazo({ ...base, objetivo: null, rolNuevo: "profesional", permisosNuevos: { panel_profesionales: true, agenda: true } })).toBeNull();
    expect(motivoRechazo({ ...base, objetivo: null, rolNuevo: "admin_local" })).not.toBeNull();
    expect(motivoRechazo({ ...base, objetivo: objetivo("socio") })).not.toBeNull();
    expect(motivoRechazo({ ...base, objetivo: objetivo("profesional"), rolNuevo: "profesional", permisosNuevos: { caja: true } })).not.toBeNull();
  });
  it("rechaza roles inventados", () => {
    expect(motivoRechazo({ nivel: "propietario", objetivo: null, rolNuevo: "root" })).not.toBeNull();
  });
});

describe("suscripción y contraseñas", () => {
  it("la suscripción queda solo para el propietario", () => {
    expect(permisosSegunRol("socio", { plan_facturacion: true }).plan_facturacion).toBe(false);
    expect(permisosSegunRol("admin_general", { plan_facturacion: true }).plan_facturacion).toBe(true);
  });
  it("el rol Profesional queda solo con Mi Panel, aunque se le pidan otros permisos", () => {
    const p = permisosSegunRol("profesional", { agenda: true, caja_cobro: true, configuracion: true, panel_profesionales: false });
    expect(p).toEqual({ agenda: false, caja_cobro: false, configuracion: false, panel_profesionales: true });
  });
  it("no deja cambiar la clave de cuentas ajenas", () => {
    expect(puedeCambiarClave({ negocioDeAlta: "n", otrosAccesos: 0, negociosPropios: 0 }, "n")).toBe(true);
    expect(puedeCambiarClave({ negocioDeAlta: "otro", otrosAccesos: 0, negociosPropios: 0 }, "n")).toBe(false);
    expect(puedeCambiarClave({ negocioDeAlta: "n", otrosAccesos: 1, negociosPropios: 0 }, "n")).toBe(false);
    expect(puedeCambiarClave({ negocioDeAlta: "n", otrosAccesos: 0, negociosPropios: 1 }, "n")).toBe(false);
  });
});
