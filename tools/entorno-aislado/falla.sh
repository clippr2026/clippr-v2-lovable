#!/bin/bash
# Simula fallas de lectura en la API local. Uso: falla.sh tabla n [500|red|401]   (n=0 la quita)
source "$(dirname "$0")/comun.sh"
curl -s "http://127.0.0.1:$CLIPPR_AISLADO_API_PORT/local/falla?tabla=$1&n=${2:-1}&modo=${3:-500}"; echo
