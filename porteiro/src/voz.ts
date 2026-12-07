// Voz da Lyra pelo Azure AI Speech (serviço oficial da Microsoft, plano grátis F0).

import type { Env } from "./env";
import { escaparXml } from "./texto";

export const MAX_TEXTO_VOZ = 1000;

export function vozConfigurada(env: Env): boolean {
  return Boolean(env.AZURE_SPEECH_CHAVE && env.AZURE_SPEECH_REGIAO);
}

export function ssml(texto: string, voz: string): string {
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR">` +
    `<voice name="${escaparXml(voz)}">${escaparXml(texto)}</voice></speak>`
  );
}

export class ErroVoz extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Gera MP3 com a voz configurada. Lança ErroVoz se o Azure recusar. */
export async function falar(env: Env, texto: string, fetcher: typeof fetch = fetch): Promise<ArrayBuffer> {
  if (!vozConfigurada(env)) throw new ErroVoz("voz do Azure não configurada", 503);
  const regiao = env.AZURE_SPEECH_REGIAO!.trim().toLowerCase();
  if (!/^[a-z0-9]+$/.test(regiao)) throw new ErroVoz("região do Azure inválida", 500);
  const resp = await fetcher(`https://${regiao}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_CHAVE!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "lyra",
    },
    body: ssml(texto, env.VOZ),
  });
  if (!resp.ok) {
    const motivo =
      resp.status === 401 || resp.status === 403
        ? "chave do Azure recusada"
        : resp.status === 429
          ? "limite do Azure atingido"
          : `Azure respondeu ${resp.status}`;
    throw new ErroVoz(motivo, 502);
  }
  return resp.arrayBuffer();
}
