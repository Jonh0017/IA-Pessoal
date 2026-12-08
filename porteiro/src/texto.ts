// Ajustes de texto: o que o modelo escreve vira fala no relógio.

/**
 * Tira o raciocínio que alguns modelos devolvem: <think>...</think> (Qwen e outros)
 * e <|channel>thought ... <channel|> (Gemma 4, às vezes mesmo com o raciocínio desligado).
 */
export function semRaciocinio(texto: string): string {
  return texto
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")
    .replace(/<\|channel>[\s\S]*?<channel\|>/g, "")
    .replace(/<\|channel>[\s\S]*$/, "")
    .replace(/<\|?[a-z_]+\|>|<\|[a-z_]+\|?>/gi, "")
    .trim();
}

/** Deixa a resposta boa para ouvir: sem markdown, emojis, listas e links. */
export function paraFala(texto: string): string {
  let t = semRaciocinio(texto);
  t = t.replace(/```[\s\S]*?```/g, " ");
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  t = t.replace(/https?:\/\/\S+/g, "");
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  t = t.replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "");
  t = t.replace(/(\*\*|__|\*|_|`|~~)/g, "");
  t = t.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "");
  t = t.replace(/\s*\n+\s*/g, " ");
  t = t.replace(/\s{2,}/g, " ");
  return t.trim();
}

/** Escapa texto para dentro de SSML. */
export function escaparXml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
