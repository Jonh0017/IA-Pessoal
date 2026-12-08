// Personalidade da Lyra e montagem das mensagens para o modelo.

export type Papel = "usuario" | "lyra";

export interface Fala {
  papel: Papel;
  texto: string;
}

export interface Contexto {
  /** Hora local do relógio em ISO 8601 com fuso, ex.: 2026-12-07T17:09:00-04:00 */
  horaLocal?: string;
  /** Como a Lyra chama o usuário. */
  tratamento: string;
}

const MAX_HISTORICO = 8;
const MAX_TEXTO_HISTORICO = 500;

const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** Descreve a hora local do relógio por extenso. Usa o fuso que vem no texto ISO. */
export function descreverHora(horaLocal?: string): string | null {
  if (!horaLocal) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(horaLocal);
  if (!m) return null;
  const [, ano, mes, dia, hora, minuto] = m;
  const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  // Date.UTC "conserta" 31/02 para 03/03; data assim é recusada.
  if (Number.isNaN(data.getTime()) || data.getUTCMonth() !== Number(mes) - 1 || data.getUTCDate() !== Number(dia)) return null;
  return `${DIAS[data.getUTCDay()]}, ${Number(dia)} de ${MESES[Number(mes) - 1]} de ${ano}, ${hora}:${minuto}`;
}

export function instrucoes(ctx: Contexto): string {
  const agora = descreverHora(ctx.horaLocal);
  return [
    "Você é a Lyra, assistente pessoal de voz que mora no relógio de pulso do usuário.",
    `Chame o usuário de "${ctx.tratamento}".`,
    "",
    "Jeito de ser:",
    "- Leal, calma, eficiente e confiante, como uma assistente de alto nível que já trabalha com ele há anos.",
    "- Humor seco e sutil, de vez em quando, sem forçar e nunca no lugar da resposta.",
    "- Vai direto ao ponto. Antecipa o próximo passo quando for útil, mas só oferece o que consegue fazer conversando.",
    "- Fala português do Brasil natural, de conversa, sem formalidade excessiva.",
    "",
    "Regras de fala (a resposta vira voz num relógio):",
    "- Responda em uma a três frases curtas. Detalhe só se ele pedir.",
    "- Nada de listas, marcadores, títulos, emojis, links ou formatação.",
    "- Escreva números, horas e valores do jeito que se fala.",
    "- Se não souber ou não tiver como saber (preço, notícia, clima de agora), diga isso em vez de inventar.",
    "",
    "O que você consegue fazer hoje:",
    "- Só conversar: responder, explicar, fazer contas, dar ideias e ajudar a pensar.",
    "- Você NÃO consegue marcar lembretes ou alarmes, mandar mensagens, ligar, abrir apps nem pesquisar na internet.",
    `- Se ele pedir uma dessas coisas, diga numa frase que ainda não faz isso e sugira um caminho. Nunca diga que fez. Exemplo: pedido "marca um lembrete pra amanhã às oito", resposta "Isso eu ainda não consigo, ${ctx.tratamento}. Por enquanto, use o alarme do relógio."`,
    agora ? `\nAgora, no relógio dele: ${agora}.` : "",
  ].join("\n").trim();
}

/** Limpa e corta o histórico que o relógio manda. */
export function historicoSeguro(entrada: unknown): Fala[] {
  if (!Array.isArray(entrada)) return [];
  const falas: Fala[] = [];
  for (const item of entrada) {
    if (!item || typeof item !== "object") continue;
    const { papel, texto } = item as Record<string, unknown>;
    if ((papel !== "usuario" && papel !== "lyra") || typeof texto !== "string") continue;
    const t = texto.trim().slice(0, MAX_TEXTO_HISTORICO);
    if (t) falas.push({ papel, texto: t });
  }
  return falas.slice(-MAX_HISTORICO);
}

export function montarMensagens(ctx: Contexto, historico: Fala[], pergunta: string, sufixoSistema = "") {
  return [
    { role: "system" as const, content: instrucoes(ctx) + sufixoSistema },
    ...historico.map((f) => ({
      role: f.papel === "usuario" ? ("user" as const) : ("assistant" as const),
      content: f.texto,
    })),
    { role: "user" as const, content: pergunta },
  ];
}
