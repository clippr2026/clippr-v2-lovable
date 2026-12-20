import * as React from "react";

const EMOJIS = [
  "😀", "😁", "😂", "😍", "😎", "🥳", "😉", "🤩", "🙌", "👏", "🙏", "💪",
  "👍", "🤝", "❤️", "💜", "💙", "🖤", "🔥", "✨", "⭐", "💯", "🎉", "🎊",
  "🎁", "🎄", "🎅", "🥂", "🍻", "☕", "💈", "✂️", "💇‍♂️", "💇‍♀️", "💅", "🧔",
  "👑", "💎", "📣", "📅", "⏰", "📍", "📲", "💸", "✅", "❌", "⚠️", "🚀",
];

/** Inserta `emoji` en la posición del cursor. Devuelve null si no entra en el máximo (nunca corta un emoji al medio). */
export function insertarEmoji(texto: string, emoji: string, desde: number, hasta: number, maximo: number) {
  const nuevo = texto.slice(0, desde) + emoji + texto.slice(hasta);
  return nuevo.length > maximo ? null : { texto: nuevo, cursor: desde + emoji.length };
}

/** Emojis para tocar debajo de un campo de texto: se agregan donde está el cursor, sin perder el foco. */
export function BarraEmojis({
  campo,
  valor,
  onChange,
  maximo,
}: {
  campo: React.RefObject<HTMLTextAreaElement | null>;
  valor: string;
  onChange: (valor: string) => void;
  maximo: number;
}) {
  function agregar(emoji: string) {
    const el = campo.current;
    const r = insertarEmoji(valor, emoji, el?.selectionStart ?? valor.length, el?.selectionEnd ?? valor.length, maximo);
    if (!r) return;
    onChange(r.texto);
    requestAnimationFrame(() => el?.setSelectionRange(r.cursor, r.cursor));
  }
  return (
    <div className="grid max-h-32 grid-cols-8 gap-1 overflow-y-auto rounded-2xl border border-white/10 bg-white/5 p-2 sm:grid-cols-12" aria-label="Emojis">
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={`Agregar ${emoji}`}
          disabled={valor.length + emoji.length > maximo}
          // Evita que el campo pierda el foco y el cursor.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => agregar(emoji)}
          className="grid aspect-square place-items-center rounded-lg text-xl leading-none transition hover:bg-white/10 disabled:opacity-30"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
