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
  /** Fatos que a Lyra guardou sobre o usuário. */
  fatos?: string[];
  /** Se a memória de longo prazo está ligada. */
  memoria?: boolean;
  /** Se o app do relógio sabe executar ações (alarme, timer...). App antigo não sabe. */
  acoesNoRelogio?: boolean;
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
    "- Vai direto ao ponto. Antecipa o próximo passo quando for útil, mas só oferece o que consegue fazer.",
    "- Fala português do Brasil natural, de conversa, sem formalidade excessiva.",
    "",
    "Regras de fala (a resposta vira voz num relógio):",
    "- Responda em uma a três frases curtas. Detalhe só se ele pedir.",
    "- Nada de listas, marcadores, títulos, emojis, links ou formatação.",
    "- Escreva números, horas e valores do jeito que se fala.",
    "- Se não souber nem tiver ferramenta para saber, diga isso em vez de inventar.",
    "",
    "Ferramentas:",
    ctx.acoesNoRelogio === false
      ? "- No relógio você ainda NÃO consegue marcar alarme, timer ou lembrete, nem ligar ou mandar mensagem: falta atualizar o app da Lyra."
      : "- No relógio: alarme, timer, lembrete (até 24 horas), abrir ligação e abrir SMS pronto. Ligação e SMS o usuário confirma na tela.",
    "- Consultas: clima, cotação de moedas e Wikipédia. Use a ferramenta em vez de chutar; com o resultado, responda com o essencial.",
    ...(ctx.memoria
      ? ['- Memória: quando ele pedir "lembra que..." ou contar algo pessoal útil, guarde. Quando pedir para esquecer, apague. "Me lembra às X" é lembrete, não memória.']
      : []),
    "- Se faltar algo para usar uma ferramenta (o horário, o contato), pergunte numa frase.",
    "- Você NÃO consegue: pesquisar notícias, abrir outros apps, ler mensagens, mexer em agenda ou pagar. Diga que ainda não faz.",
    `- Nunca diga que fez algo sem ter usado a ferramenta. Exemplo: pedido "manda um e-mail pro João", resposta "E-mail eu ainda não mando, ${ctx.tratamento}. Posso abrir um SMS pra ele."`,
    ...(ctx.fatos?.length
      ? ["", "O que você já sabe sobre ele (guardado a pedido dele):", ...ctx.fatos.map((f) => `- ${f}`)]
      : []),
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
