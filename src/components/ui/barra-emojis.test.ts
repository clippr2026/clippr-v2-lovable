import { describe, expect, it } from "vitest";
import { insertarEmoji } from "./barra-emojis";

describe("insertarEmoji", () => {
  it("lo pone donde está el cursor y reemplaza lo seleccionado", () => {
    expect(insertarEmoji("Hola todos", "🎉", 4, 4, 60)).toEqual({ texto: "Hola🎉 todos", cursor: 6 });
    expect(insertarEmoji("Hola todos", "🎉", 5, 10, 60)?.texto).toBe("Hola 🎉");
  });
  it("si no entra en el máximo, no lo agrega", () => {
    expect(insertarEmoji("abc", "🎉", 3, 3, 4)).toBeNull();
  });
});
