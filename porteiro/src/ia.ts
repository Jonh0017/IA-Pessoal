// Ouvido (Whisper) e cérebro (modelo de conversa) no Workers AI.

import type { Env } from "./env";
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
    condition_on_previous_text: false,
    initial_prompt: "Conversa com a Lyra, assistente pessoal.",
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

export async function responder(env: Env, ctx: Contexto, historico: Fala[], pergunta: string): Promise<string> {
  const modelo = env.MODELO_IA;
  const sufixo = QWEN3.test(modelo) ? "\n/no_think" : "";
  const entrada: Record<string, unknown> = {
    messages: montarMensagens(ctx, historico, pergunta, sufixo),
    max_tokens: 300,
    temperature: 0.6,
  };
  if (DESLIGA_RACIOCINIO.some((r) => r.test(modelo))) {
    entrada.chat_template_kwargs = { enable_thinking: false };
  }
  const saida = await runner(env)(modelo, entrada);
  return paraFala(textoDaResposta(saida));
}
