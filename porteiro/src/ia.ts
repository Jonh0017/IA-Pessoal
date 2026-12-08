// Ouvido (Whisper) e cérebro (modelo de conversa) no Workers AI.

import type { Env } from "./env";
import { type Acao, type ContextoFerramentas, definicoes, executar } from "./ferramentas";
import { type Contexto, type Fala, montarMensagens } from "./lyra";
import { paraFala } from "./texto";

const WHISPER = "@cf/openai/whisper-large-v3-turbo";

/** Modelos que aceitam desligar o raciocínio por chat_template_kwargs. */
const DESLIGA_RACIOCINIO = [/gemma-4/i, /glm-4/i, /kimi-k2\.6/i];
/** Modelos Qwen3 que entendem /no_think no prompt. */
const QWEN3 = /qwen3/i;

type RunAi = (modelo: string, entrada: Record<string, unknown>) => Promise<unknown>;

function runner(env: Env): RunAi {
  return (modelo, entrada) => (env.AI.run as unknown as RunAi)(modelo, entrada);
}

/** Transcreve áudio em base64 (m4a, mp3, wav, ogg...). */
export async function ouvir(env: Env, audioBase64: string): Promise<string> {
  const saida = (await runner(env)(WHISPER, {
    audio: audioBase64,
    task: "transcribe",
    language: "pt",
    vad_filter: true,
    // Sem initial_prompt: nos testes não melhorou a transcrição e às vezes dobrou o tempo.
  })) as { text?: string };
  return (saida?.text ?? "").trim();
}

/** Extrai o texto da resposta nos dois formatos que o Workers AI devolve. */
export function textoDaResposta(saida: unknown): string {
  if (typeof saida === "string") return saida;
  if (!saida || typeof saida !== "object") return "";
  const o = saida as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> };
  if (typeof o.response === "string") return o.response;
  const c = o.choices?.[0]?.message?.content;
  return typeof c === "string" ? c : "";
}

export interface Conversa {
  resposta: string;
  acoes: Acao[];
  ferramentas: string[];
}

interface ChamadaFerramenta {
  id?: string;
  function?: { name?: string; arguments?: unknown };
}

/** Chamadas de ferramenta na resposta do modelo (formato OpenAI do Workers AI). */
export function chamadasDaResposta(saida: unknown): ChamadaFerramenta[] {
  if (!saida || typeof saida !== "object") return [];
  const o = saida as { tool_calls?: unknown; choices?: Array<{ message?: { tool_calls?: unknown } }> };
  const lista = o.choices?.[0]?.message?.tool_calls ?? o.tool_calls;
  return Array.isArray(lista) ? (lista as ChamadaFerramenta[]).filter((c) => c?.function?.name) : [];
}

/** Rodadas de ferramenta antes de exigir a resposta final. */
const MAX_RODADAS = 3;

export async function responder(
  env: Env,
  ctx: Contexto,
  historico: Fala[],
  pergunta: string,
  extra: Omit<ContextoFerramentas, "env" | "horaLocal"> = {},
): Promise<Conversa> {
  const modelo = env.MODELO_IA;
  const sufixo = QWEN3.test(modelo) ? "\n/no_think" : "";
  const mensagens: Array<Record<string, unknown>> = montarMensagens(ctx, historico, pergunta, sufixo);
  const tools = definicoes(env, ctx.acoesNoRelogio !== false);
  const acoes: Acao[] = [];
  const usadas: string[] = [];
  const falas: string[] = [];
  const ctxFerramentas: ContextoFerramentas = { ...extra, env, horaLocal: ctx.horaLocal };

  for (let rodada = 0; rodada <= MAX_RODADAS; rodada++) {
    const entrada: Record<string, unknown> = { messages: mensagens, max_tokens: 300, temperature: 0.6 };
    if (rodada < MAX_RODADAS) entrada.tools = tools;
    if (DESLIGA_RACIOCINIO.some((r) => r.test(modelo))) {
      entrada.chat_template_kwargs = { enable_thinking: false };
    }
    const saida = await runner(env)(modelo, entrada);
    const chamadas = rodada < MAX_RODADAS ? chamadasDaResposta(saida) : [];
    const texto = paraFala(textoDaResposta(saida));
    if (chamadas.length === 0) {
      return { resposta: texto || falas.join(" "), acoes, ferramentas: usadas };
    }

    mensagens.push({
      role: "assistant",
      content: textoDaResposta(saida) || "",
      tool_calls: chamadas.map((c, i) => ({
        id: c.id ?? `chamada_${rodada}_${i}`,
        type: "function",
        function: {
          name: c.function!.name,
          arguments: typeof c.function!.arguments === "string" ? c.function!.arguments : JSON.stringify(c.function!.arguments ?? {}),
        },
      })),
    });
    let soDoRelogio = true;
    const falasAntes = falas.length;
    for (const [i, c] of chamadas.entries()) {
      const nome = c.function!.name!;
      usadas.push(nome);
      const r = await executar(nome, c.function!.arguments, ctxFerramentas);
      if (r.acao) acoes.push(r.acao);
      if (r.fala) falas.push(r.fala);
      else soDoRelogio = false;
      mensagens.push({ role: "tool", tool_call_id: c.id ?? `chamada_${rodada}_${i}`, name: nome, content: r.paraModelo });
    }
    // Só ações do relógio que deram certo: a frase pronta basta, sem outra ida ao modelo.
    if (soDoRelogio && falas.length - falasAntes === chamadas.length) {
      return { resposta: falas.join(" "), acoes, ferramentas: usadas };
    }
  }
  return { resposta: falas.join(" "), acoes, ferramentas: usadas };
}
