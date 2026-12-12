#!/bin/bash
# Lista las escrituras registradas por la API local desde la línea N. Uso: escrituras.sh N [largo]
source "$(dirname "$0")/comun.sh"
L="$CLIPPR_AISLADO_DIR/registros/escrituras.log"; touch "$L"
tail -n +$(( ${1:-0} + 1 )) "$L" | python3 -c "
import json,sys
for l in sys.stdin:
    j=json.loads(l)
    if j['m']!='RPC' and j.get('tabla')!='profiles': print(j['t'][11:19], j['m'], j.get('tabla') or j.get('fn'), (j.get('q') or '')[:70], json.dumps(j.get('body'),ensure_ascii=False)[:${2:-120}])
"
wc -l < "$L"
