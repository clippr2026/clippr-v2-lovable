#!/bin/bash
# Guarda la huella de la configuración (negocio, sucursales, servicios, equipo, medios de pago...). Uso: huella.sh nombre
source "$(dirname "$0")/comun.sh"
mkdir -p "$CLIPPR_AISLADO_DIR/huellas"
psql_copia -q -f "$HERR/huella.sql" 2>&1 | grep -v "^SET" > "$CLIPPR_AISLADO_DIR/huellas/$1.txt"
wc -l < "$CLIPPR_AISLADO_DIR/huellas/$1.txt"
