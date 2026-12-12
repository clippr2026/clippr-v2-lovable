# Compara dos huellas. Uso: python3 diferencias.py antes despues
import os, sys
D = os.environ.get("CLIPPR_AISLADO_DIR", "/private/tmp/clippr-aislado") + "/huellas"
NOMBRES = {"478c04f8-65ed-4cbf-8ecf-4ebaf070880b": "MONSERRAT", "6bc389d9-d521-4ec4-9842-b00fc5bc3fcb": "RECOLETA"}
def leer(n):
    r = {}
    for l in open(f"{D}/{n}.txt"):
        p = l.strip().rsplit("|", 1)
        if len(p) == 2: r[p[0]] = p[1]
    return r
a, b = leer(sys.argv[1]), leer(sys.argv[2])
n = 0
for k in sorted(set(a) | set(b)):
    if a.get(k) != b.get(k):
        n += 1
        for i, nom in NOMBRES.items(): k = k.replace(i, nom)
        print("CAMBIO" if k in a and k in b else ("NUEVO" if k not in a else "FALTA"), k)
print("diferencias:", n)
