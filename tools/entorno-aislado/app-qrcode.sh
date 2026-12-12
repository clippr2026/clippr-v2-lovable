#!/bin/bash
# Si el paquete qrcode no está instalado (node_modules incompleto), pone uno vacío para que la app arranque.
# Lo correcto es "npm install"; esto es solo para el entorno aislado. Uso: app-qrcode.sh poner|quitar
cd "$(dirname "$0")/../.."
M=node_modules/qrcode
case "$1" in
  poner) [ -d "$M" ] && exit 0; mkdir -p "$M"; echo '{"name":"qrcode","version":"0.0.0-stub-entorno-aislado","main":"index.js","module":"index.js","type":"module"}' > "$M/package.json"
         echo 'const f=async()=>"";export const toDataURL=f;export const toString=f;export const toCanvas=f;export default {toDataURL:f,toString:f,toCanvas:f};' > "$M/index.js"; echo "qrcode simulado";;
  quitar) grep -q stub-entorno-aislado "$M/package.json" 2>/dev/null && rm -rf "$M" && echo "qrcode simulado quitado";;
esac
