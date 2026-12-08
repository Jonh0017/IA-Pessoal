// Porteiro da Lyra: o relógio fala com este Worker na Cloudflare.
//
// Rotas:
//   GET  /saude     estado (sem chave)
//   GET  /app       leva ao APK mais recente do relógio
//   GET  /confere   só confere a chave (o relógio usa ao configurar; não gasta IA)
//   POST /conversa  {audio_base64 | texto, hora_local?, historico?, acoes?} -> {ouvi, resposta, acoes, ferramentas, ms}
//   POST /voz       {texto} -> audio/mpeg com a voz da Lyra (503 se a voz do Azure não estiver configurada)

import type { Env } from "./env";
import { type Local, lerFatos } from "./ferramentas";
import { ouvir, responder } from "./ia";
import { historicoSeguro } from "./lyra";
import { ErroVoz, MAX_TEXTO_VOZ, falar, vozConfigurada } from "./voz";

export const VERSAO = "0.2.0";
const MAX_CORPO = 1_500_000; // ~1 MB de áudio em base64
const MAX_PERGUNTA = 1000;

function json(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function erro(mensagem: string, status: number): Response {
  return json({ erro: mensagem }, status);
}

/** Compara em tempo constante para não vazar a chave pelo tempo de resposta. */
export function chaveConfere(recebida: string | null, esperada: string | undefined): boolean {
  if (!esperada || !recebida) return false;
  const a = new TextEncoder().encode(recebida);
  const b = new TextEncoder().encode(esperada);
  let diferenca = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diferenca |= (a[i] ?? 0) ^ b[i];
  return diferenca === 0;
}

async function lerJson(req: Request): Promise<Record<string, unknown> | null> {
  const tamanho = Number(req.headers.get("Content-Length") ?? "0");
  if (tamanho > MAX_CORPO) return null;
  const bruto = await req.text();
  if (bruto.length > MAX_CORPO) return null;
  try {
    const dados = JSON.parse(bruto);
    return dados && typeof dados === "object" && !Array.isArray(dados) ? dados : null;
  } catch {
    return null;
  }
}

async function conversa(req: Request, env: Env): Promise<Response> {
  const dados = await lerJson(req);
  if (!dados) return erro("pedido inválido ou grande demais", 400);

  const t0 = Date.now();
  let pergunta = typeof dados.texto === "string" ? dados.texto.trim() : "";
  let msOuvido = 0;
  if (!pergunta && typeof dados.audio_base64 === "string" && dados.audio_base64) {
    pergunta = await ouvir(env, dados.audio_base64);
    msOuvido = Date.now() - t0;
    if (!pergunta) return json({ ouvi: "", resposta: "", ms: { ouvido: msOuvido, ia: 0, total: msOuvido } });
  }
  if (!pergunta) return erro("mande texto ou áudio", 400);
  pergunta = pergunta.slice(0, MAX_PERGUNTA);

  const t1 = Date.now();
  const cf = (req as Request & { cf?: IncomingRequestCfProperties }).cf;
  const { resposta, acoes, ferramentas } = await responder(
    env,
    {
      horaLocal: typeof dados.hora_local === "string" ? dados.hora_local : undefined,
      tratamento: env.TRATAMENTO,
      fatos: await lerFatos(env),
      memoria: Boolean(env.MEMORIA),
      // O app novo manda "acoes": true. O antigo não executa ações; então não oferecemos.
      acoesNoRelogio: dados.acoes === true,
    },
    historicoSeguro(dados.historico),
    pergunta,
    { local: localDaRequisicao(cf) },
  );
  const msIa = Date.now() - t1;
  return json({
    ouvi: pergunta,
    resposta: resposta || "Desculpe, não consegui pensar numa resposta agora.",
    acoes,
    ferramentas,
    ms: { ouvido: msOuvido, ia: msIa, total: Date.now() - t0 },
  });
}

/** Região aproximada do relógio pelo IP (a Cloudflare já entrega isso; nada sai daqui). */
function localDaRequisicao(cf?: IncomingRequestCfProperties): Local | undefined {
  const latitude = Number(cf?.latitude);
  const longitude = Number(cf?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || cf?.latitude === undefined) return undefined;
  return { latitude, longitude, cidade: typeof cf?.city === "string" ? cf.city : undefined };
}

async function voz(req: Request, env: Env): Promise<Response> {
  if (!vozConfigurada(env)) return erro("voz do Azure não configurada: use a voz do relógio", 503);
  const dados = await lerJson(req);
  const texto = typeof dados?.texto === "string" ? dados.texto.trim() : "";
  if (!texto) return erro("mande o texto", 400);
  if (texto.length > MAX_TEXTO_VOZ) return erro("texto grande demais para a voz", 413);
  try {
    const mp3 = await falar(env, texto);
    return new Response(mp3, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ErroVoz) return erro(e.message, e.status);
    throw e;
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const rota = `${req.method} ${url.pathname.replace(/\/+$/, "") || "/"}`;

    if (rota === "GET /saude" || rota === "GET /") {
      return json({
        ok: true,
        nome: "Lyra",
        versao: VERSAO,
        modelo: env.MODELO_IA,
        voz: vozConfigurada(env) ? env.VOZ : "voz do relógio",
        chave_definida: Boolean(env.LYRA_CHAVE),
      });
    }
    if (rota === "GET /app") return Response.redirect(env.APK_URL, 302);

    if (rota !== "POST /conversa" && rota !== "POST /voz" && rota !== "GET /confere") return erro("rota não existe", 404);
    if (!env.LYRA_CHAVE) return erro("defina o segredo LYRA_CHAVE no painel da Cloudflare", 503);
    if (!chaveConfere(req.headers.get("X-Lyra-Chave"), env.LYRA_CHAVE)) return erro("chave errada", 401);
    if (rota === "GET /confere") return json({ ok: true });

    try {
      return rota === "POST /conversa" ? await conversa(req, env) : await voz(req, env);
    } catch (e) {
      console.error("falha em", rota, e);
      return erro("falha interna; tente de novo", 500);
    }
  },
} satisfies ExportedHandler<Env>;
