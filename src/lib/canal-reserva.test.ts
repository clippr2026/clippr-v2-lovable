import { describe, expect, it } from "vitest";
import { CANALES_RESERVA, canalDeParametros, canalDeReferencia, enlaceConCanal, sinAgregados } from "./canal-reserva";

describe("Canal de la reserva", () => {
  it("reconoce el enlace del perfil de Instagram", () => {
    expect(canalDeParametros("?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=PAZ")).toBe("instagram");
  });
  it("la marca de Clippr manda sobre lo que agregue la red", () => {
    expect(canalDeParametros("?de=ad&utm_source=ig&fbclid=x")).toBe("anuncio");
    expect(canalDeParametros("?de=wa&fbclid=x", "Instagram 300")).toBe("whatsapp");
  });
  it("fbclid solo se decide por la app, y sin app conocida no se adivina", () => {
    expect(canalDeParametros("?fbclid=x", "Mozilla Instagram 300")).toBe("instagram");
    expect(canalDeParametros("?fbclid=x", "Mozilla [FBAN/FBIOS]")).toBe("facebook");
    expect(canalDeParametros("?fbclid=x", "Safari")).toBe("otro");
  });
  it("distingue anuncios pagos de publicaciones", () => {
    expect(canalDeParametros("?utm_source=facebook&utm_medium=paid_social")).toBe("anuncio");
    expect(canalDeParametros("?gclid=x")).toBe("anuncio");
    expect(canalDeParametros("?utm_source=facebook&utm_medium=social")).toBe("facebook");
  });
  it("sin marcas ni una marca inventada no hay canal", () => {
    expect(canalDeParametros("?sucursal=abc")).toBeNull();
    expect(canalDeParametros("?de=xx")).toBeNull();
  });
  it("usa la página anterior, salvo que sea la propia app o un dominio parecido", () => {
    expect(canalDeReferencia("https://www.google.com.ar/", "myclippr.com")).toBe("google");
    expect(canalDeReferencia("https://l.instagram.com/?u=1", "myclippr.com")).toBe("instagram");
    expect(canalDeReferencia("https://www.myclippr.com/auro", "myclippr.com")).toBeNull();
    expect(canalDeReferencia("", "myclippr.com")).toBeNull();
    expect(canalDeReferencia("https://noinstagram.com/", "myclippr.com")).toBe("otro");
  });
  it("acorta la dirección sin perder sucursal, profesional ni el resto", () => {
    expect(sinAgregados("https://myclippr.com/un-local?utm_source=ig&fbclid=PAZ")).toBe("/un-local");
    expect(sinAgregados("https://myclippr.com/un-local?sucursal=b1&fbclid=x&professional=p1&de=wa#fotos")).toBe("/un-local?sucursal=b1&professional=p1#fotos");
    expect(sinAgregados("https://myclippr.com/un-local?sucursal=b1")).toBeNull();
  });
  it("cada botón copia un enlace que después se reconoce como ese canal", () => {
    for (const base of ["https://myclippr.com/un-local", "https://myclippr.com/un-local/centro", "https://myclippr.com/reservar/un-local?professional=p1"]) {
      for (const c of CANALES_RESERVA.filter((x) => x !== "directo" && x !== "otro")) {
        const u = enlaceConCanal(base, c);
        expect(canalDeParametros(new URL(u).search)).toBe(c);
        expect("https://myclippr.com" + sinAgregados(u)).toBe(base);
      }
    }
    expect(enlaceConCanal("", "whatsapp")).toBe("");
  });
});
