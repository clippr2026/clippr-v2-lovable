import * as React from "react";
import { cn } from "@/lib/utils";
import { PAY_METHOD_LABEL, type PayMethod } from "@/components/cash-register/register-payment";
import { fmtDateOnly, money } from "./movimiento-format";
import type { ProfAdvance, SettlementRun } from "@/hooks/use-professionals-data";

type Renglon = { clave: string; titulo: string; detalle?: string; importe: number };

// Todo lo que sumó o restó en una liquidación además de las comisiones y propinas, renglón por renglón.
export function AdelantosYAjustes({
  run,
  advances,
  saldoAdelantosAnterior,
}: {
  run: SettlementRun;
  advances: ProfAdvance[];
  saldoAdelantosAnterior: number;
}) {
  const adelantos: Renglon[] = [...advances]
    .sort((a, b) => String(a.advanced_at).localeCompare(String(b.advanced_at)))
    .map((a) => ({
      clave: a.id,
      titulo: fmtDateOnly(a.display_date ?? a.advanced_at),
      detalle: [PAY_METHOD_LABEL[a.payment_method as PayMethod] ?? a.payment_method, a.note].filter(Boolean).join(" · "),
      importe: -Number(a.amount ?? 0),
    }));
  if (saldoAdelantosAnterior > 0)
    adelantos.unshift({ clave: "anterior", titulo: "Saldo de adelantos anterior", importe: -saldoAdelantosAnterior });
  const trasladado = Number(run.advance_balance_carried ?? 0);
  if (trasladado > 0)
    adelantos.push({ clave: "trasladado", titulo: "Pasa a la próxima liquidación", importe: trasladado });
  const puntualidad: Renglon[] = (run.presentismo_items ?? []).map((p, i) => ({
    clave: `p${i}`,
    titulo: fmtDateOnly(p.date),
    detalle:
      p.status === "ausente"
        ? "Ausente"
        : p.status === "tarde"
          ? `Tarde${Number(p.late_minutes ?? 0) > 0 ? ` · ${p.late_minutes} min` : ""}`
          : "A tiempo",
    importe: -Number(p.discount_amount_applied ?? 0),
  }));
  const manuales = (items: SettlementRun["adjustment_items"] | null, signo: 1 | -1, titulo: string): Renglon[] =>
    (items ?? []).map((it, i) => ({ clave: `${titulo}${i}`, titulo: it.reason || titulo, importe: signo * Number(it.amount ?? 0) }));

  const grupos = [
    { titulo: "Adelantos", renglones: adelantos },
    { titulo: "Puntualidad", renglones: puntualidad.filter((r) => r.importe !== 0) },
    { titulo: "Adicionales", renglones: manuales(run.adjustment_items, 1, "Adicional") },
    { titulo: "Deducciones", renglones: manuales(run.deduction_items, -1, "Deducción") },
  ].filter((g) => g.renglones.length > 0);

  if (grupos.length === 0) {
    return <div className="cj-tarjeta cj-suave px-4 py-8 text-center text-sm">Esta liquidación no tuvo adelantos ni ajustes.</div>;
  }
  return (
    <>
      {grupos.map((g) => (
        <div key={g.titulo} className="cj-tarjeta px-4 py-4 text-sm">
          <div className="cj-texto text-base font-bold">{g.titulo}</div>
          <div className="cj-linea mt-3 divide-y border-t">
            {g.renglones.map((r) => (
              <div key={r.clave} className="cj-linea flex items-start justify-between gap-3 py-2.5 last:pb-0">
                <div className="min-w-0">
                  <div className="cj-texto font-semibold">{r.titulo}</div>
                  {r.detalle && <div className="cj-suave break-words text-[12.5px]">{r.detalle}</div>}
                </div>
                <span className={cn("shrink-0 font-semibold tabular-nums", r.importe < 0 ? "cj-rojo" : "cj-verde")}>
                  {r.importe < 0 ? "−" : "+"}
                  {money(Math.abs(r.importe))}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
