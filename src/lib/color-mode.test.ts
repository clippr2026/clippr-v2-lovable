import { beforeEach, vi, describe, expect, it } from "vitest";
import { COLOR_MODE_BOOT_SCRIPT, COLOR_MODE_KEY, applyColorMode, haySesionGuardada, readLightMode, readTema, setTema } from "./color-mode";

const SESION = "sb-proyecto-auth-token";

// Entorno mínimo sin jsdom: localStorage, location, matchMedia y documentElement.classList.
const almacen = new Map<string, string>();
const clases = new Set<string>();
const localStorageFalso = {
  get length() { return almacen.size; },
  key: (i: number) => [...almacen.keys()][i] ?? null,
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
  clear: () => almacen.clear(),
};
const ruta = { pathname: "/" };
const doc = {
  documentElement: { classList: { toggle: (c: string, on: boolean) => void (on ? clases.add(c) : clases.delete(c)), add: (c: string) => void clases.add(c), contains: (c: string) => clases.has(c) } },
  querySelector: () => null,
};
vi.stubGlobal("localStorage", localStorageFalso);
vi.stubGlobal("document", doc);
vi.stubGlobal("location", ruta);
vi.stubGlobal("window", { location: ruta, matchMedia: () => ({ matches: false }) });

const arranque = (path: string) => {
  clases.clear();
  ruta.pathname = path;
  new Function("localStorage", "document", "location", "window", "matchMedia", COLOR_MODE_BOOT_SCRIPT)(localStorageFalso, doc, ruta, { matchMedia: () => ({ matches: false }) }, () => ({ matches: false }));
  return clases.has("modo-claro");
};

describe("tema: claro por defecto, preferencia solo con sesión", () => {
  beforeEach(() => {
    almacen.clear();
    clases.clear();
  });

  it("visitante: siempre claro, aunque haya preferencia oscura guardada", () => {
    localStorage.setItem(COLOR_MODE_KEY, "dark");
    expect(haySesionGuardada()).toBe(false);
    expect(readLightMode()).toBe(true);
    expect(arranque("/servicios")).toBe(true);
    expect(arranque("/login")).toBe(true);
  });

  it("con sesión sin elegir: claro; con oscuro guardado: oscuro", () => {
    localStorage.setItem(SESION, "{}");
    expect(readTema()).toBe("claro");
    expect(arranque("/agenda")).toBe(true);
    localStorage.setItem(COLOR_MODE_KEY, "dark");
    expect(readLightMode()).toBe(false);
    expect(arranque("/agenda")).toBe(false);
    expect(arranque("/negocio/x")).toBe(false);
  });

  it("al cerrar sesión vuelve a claro; la preferencia sigue guardada", () => {
    localStorage.setItem(SESION, "{}");
    localStorage.setItem(COLOR_MODE_KEY, "dark");
    applyColorMode("/agenda");
    expect(clases.has("modo-claro")).toBe(false);
    localStorage.removeItem(SESION);
    applyColorMode("/login");
    expect(clases.has("modo-claro")).toBe(true);
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe("dark");
  });

  it("la portada y la demo de la landing quedan oscuras", () => {
    expect(arranque("/")).toBe(false);
    expect(arranque("/landing-demo")).toBe(false);
  });

  it("elegir oscuro con sesión lo aplica y se guarda", () => {
    localStorage.setItem(SESION, "{}");
    setTema("oscuro");
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe("dark");
    expect(clases.has("modo-claro")).toBe(false);
  });
});
