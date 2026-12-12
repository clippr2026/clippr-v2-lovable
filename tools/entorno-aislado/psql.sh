#!/bin/bash
# Consulta la copia aislada. Uso: psql.sh -c "select ..."
source "$(dirname "$0")/comun.sh"; psql_copia "$@"
