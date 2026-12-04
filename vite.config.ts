import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { nitro } from "nitro/vite";
import { readFileSync } from "node:fs";

// Identificador de esta versión del build (el commit en Vercel). El navegador lo compara con el
// que informa el servidor (/api/version) para avisar que hay una versión nueva.
const APP_BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36);

// Versión visible de la app (pie de Configuración): sale de "version" en package.json; se sube en cada lanzamiento.
const APP_VERSION = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "1.0.0";

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    define: { __APP_BUILD_ID__: JSON.stringify(APP_BUILD_ID), __APP_VERSION__: JSON.stringify(APP_VERSION) },
    plugins: [
      nitro({
        preset: "vercel",
      }),
    ],
  },
});
