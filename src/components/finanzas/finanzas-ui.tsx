import * as React from "react";
import { cn } from "@/lib/utils";

/** $1.234.567 con signo: −$500.000 */
export function plata(n: number): string {
  const v = Math.round(Math.abs(n));
  return `${n < 0 && v > 0 ? "−" : ""}$${v.toLocaleString("es-AR")}`;
}

export function aNumero(s: string): number {
  const n = Number(String(s).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/** 984200 → 984.200 (la coma queda como separador de decimales). */
export function conPuntos(v: string): string {
  const [ent, dec] = v.split(",");
  const g = (ent ?? "").replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return dec !== undefined ? `${g},${dec}` : g;
}

export const campoCls =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-violet-400/50";

// Fecha: en iPhone el campo nativo tiene un ancho propio y se sale del margen; así queda dentro.
export const campoFechaCls = `${campoCls} block min-w-0 max-w-full appearance-none text-left [&::-webkit-date-and-time-value]:text-left`;

export function Etiqueta({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-sm font-semibold text-white">{children}</div>;
}

export function Importe({
  value,
  onChange,
  placeholder = "Importe",
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-white/55">$</span>
      <input
        className={cn(campoCls, "pl-7")}
        value={conPuntos(value)}
        inputMode="decimal"
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => {
          // Se guarda sin puntos (984200 o 984200,5) y se muestra con puntos de mil.
          const limpio = e.target.value.replace(/\./g, "").replace(/[^\d,]/g, "");
          const [ent, ...resto] = limpio.split(",");
          onChange(resto.length ? `${ent},${resto.join("").slice(0, 2)}` : ent);
        }}
      />
    </div>
  );
}

/** Opciones en píldora (2 o 3 columnas). */
export function Opciones<T extends string>({
  opciones,
  valor,
  onChange,
}: {
  opciones: { value: T; label: string; detalle?: string; deshabilitada?: boolean }[];
  valor: T | "";
  onChange: (v: T) => void;
}) {
  return (
    <div className={cn("grid gap-2", opciones.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {opciones.map((o) => {
        const activa = valor === o.value;
        return (
          <button
            key={o.value}
            type="button"
            disabled={o.deshabilitada}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-xl border px-3 py-2.5 text-left text-sm transition disabled:opacity-40",
              activa
                ? "border-violet-400/60 bg-gradient-to-br from-sky-500/20 to-violet-500/20 text-foreground"
                : "border-white/10 bg-white/[0.03] text-muted-foreground hover:bg-white/[0.06]",
            )}
          >
            <span className="block text-center font-semibold">{o.label}</span>
            {o.detalle ? <span className="mt-0.5 block text-center text-[11px] leading-snug opacity-70">{o.detalle}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function BotonPrimario({ children, onClick, disabled, className }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-400 to-violet-500 px-6 text-sm font-semibold text-background transition active:scale-[0.98] disabled:opacity-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function FilaDato({ etiqueta, valor, fuerte, tono }: { etiqueta: React.ReactNode; valor: React.ReactNode; fuerte?: boolean; tono?: "pos" | "neg" | "aviso" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className={cn("text-sm", fuerte ? "font-semibold text-white" : "text-white/65")}>{etiqueta}</span>
      <span
        className={cn(
          "text-right tabular-nums",
          fuerte ? "text-base font-bold" : "text-sm font-semibold",
          tono === "pos" ? "text-emerald-400" : tono === "neg" ? "text-rose-400" : tono === "aviso" ? "text-amber-400" : "text-white",
        )}
      >
        {valor}
      </span>
    </div>
  );
}

export const TONO_SEMAFORO = {
  ok: { texto: "text-emerald-400", fondo: "bg-emerald-400/10", anillo: "ring-emerald-400/30", barra: "from-emerald-400 to-teal-400" },
  atencion: { texto: "text-amber-400", fondo: "bg-amber-400/10", anillo: "ring-amber-400/30", barra: "from-amber-400 to-orange-400" },
  alerta: { texto: "text-rose-400", fondo: "bg-rose-400/10", anillo: "ring-rose-400/30", barra: "from-rose-400 to-pink-500" },
} as const;

export function diaBA(iso: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
}

export function fechaHoraCorta(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("es-AR", { day: "numeric", month: "short", timeZone: "America/Argentina/Buenos_Aires" })} · ${d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" })}`;
}

/** Avisa a los demás propietarios y socios de un retiro personal (si los avisos están activos). Nunca frena el retiro. */
export async function avisarRetiro(movementId: unknown) {
  try {
    if (typeof movementId !== "string") return;
    const { supabase } = await import("@/integrations/supabase/client");
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/finanzas-aviso", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ movementId }),
    });
  } catch {
    /* el aviso es un extra */
  }
}
