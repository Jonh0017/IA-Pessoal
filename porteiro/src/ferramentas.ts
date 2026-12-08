// Ferramentas da Lyra.
//
// Dois tipos:
//   - do porteiro: rodam aqui na Cloudflare (clima, cotação, Wikipédia, memória) e o resultado volta para o modelo;
//   - do relógio: viram "ações" que o app executa com intents do Android (alarme, timer, lembrete, ligar, mensagem).

import type { Env } from "./env";

export interface Local {
  latitude?: number;
  longitude?: number;
  cidade?: string;
}

/** Ação que o relógio executa. */
export type Acao =
  | { tipo: "alarme"; hora: number; minuto: number; rotulo: string }
  | { tipo: "timer"; segundos: number; rotulo: string }
  | { tipo: "ligar"; contato: string }
  | { tipo: "mensagem"; contato: string; texto: string };

export interface ContextoFerramentas {
  env: Env;
  horaLocal?: string;
  local?: Local;
  buscar?: typeof fetch;
}

export interface Resultado {
  /** Texto que volta para o modelo. */
  paraModelo: string;
  /** Ação para o relógio, se houver. */
  acao?: Acao;
  /** Frase pronta para falar quando a ferramenta é do relógio (evita outra ida ao modelo). */
  fala?: string;
}

const USER_AGENT = "LyraAssistente/0.2 (assistente de voz pessoal, codigo aberto)";
const MAX_FATOS = 40;
const MAX_FATO = 200;
const CHAVE_FATOS = "fatos";

type Esquema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
interface Definicao {
  type: "function";
  function: { name: string; description: string; parameters: Esquema };
}

function def(name: string, description: string, properties: Record<string, unknown>, required: string[] = []): Definicao {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required } } };
}

const inteiro = (description: string) => ({ type: "integer", description });
const texto = (description: string) => ({ type: "string", description });

/** Definições no formato que o Gemma 4 entende (o mesmo da OpenAI). */
export function definicoes(env: Env, comRelogio = true) {
  const todas: Definicao[] = [
    def("alarme", "Marca um alarme no relógio para uma hora do dia.", {
      hora: inteiro("Hora, de 0 a 23."),
      minuto: inteiro("Minuto, de 0 a 59."),
      rotulo: texto("Nome curto do alarme."),
    }, ["hora", "minuto"]),
    def("timer", "Liga um timer (contagem regressiva) no relógio.", {
      segundos: inteiro("Duração total em segundos."),
      rotulo: texto("Nome curto do timer."),
    }, ["segundos"]),
    def("lembrete", "Lembra o usuário de algo: toca no relógio no horário certo, com o texto. Use daqui_minutos para tempo relativo ou hora e minuto para horário. Só até 24 horas à frente.", {
      texto: texto("Do que lembrar, curto."),
      daqui_minutos: inteiro("Daqui a quantos minutos."),
      hora: inteiro("Hora, de 0 a 23."),
      minuto: inteiro("Minuto, de 0 a 59."),
    }, ["texto"]),
    def("ligar", "Abre a discagem para um contato ou número. O usuário confirma no relógio.", {
      contato: texto("Nome do contato ou número."),
    }, ["contato"]),
    def("mensagem", "Abre um SMS pronto para um contato. O usuário confirma o envio no relógio.", {
      contato: texto("Nome do contato ou número."),
      texto: texto("Texto da mensagem."),
    }, ["contato", "texto"]),
    def("clima", "Tempo agora e previsão de hoje, amanhã e depois. Sem cidade, usa a região do usuário.", {
      cidade: texto("Cidade, se o usuário disse uma."),
    }),
    def("cotacao", "Cotação de moeda ou cripto em reais, agora.", {
      moeda: texto("Código: USD, EUR, GBP, ARS, BTC, ETH..."),
    }, ["moeda"]),
    def("wikipedia", "Resumo da Wikipédia sobre uma pessoa, lugar, fato ou assunto.", {
      assunto: texto("O que procurar."),
    }, ["assunto"]),
  ];
  const lista = comRelogio ? todas : todas.filter((d) => !FERRAMENTAS_DO_RELOGIO.has(d.function.name));
  if (env.MEMORIA) {
    lista.push(
      def("guardar_memoria", "Guarda um fato sobre o usuário para sempre (gostos, nomes, rotina). Só quando ele pedir para lembrar ou contar algo pessoal útil.", {
        fato: texto("O fato, numa frase curta na terceira pessoa."),
      }, ["fato"]),
      def("esquecer_memoria", "Apaga fatos guardados que contenham um trecho.", {
        trecho: texto("Palavra ou trecho do fato a apagar."),
      }, ["trecho"]),
    );
  }
  return lista;
}

export const FERRAMENTAS_DO_RELOGIO = new Set(["alarme", "timer", "lembrete", "ligar", "mensagem"]);

// ---- utilidades ----

function numero(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : undefined;
}

function linha(v: unknown, max = 120): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** "7:05" por extenso de fala: "sete e cinco" fica com o modelo; aqui só "7h05". */
export function horaFalada(hora: number, minuto: number): string {
  return minuto === 0 ? `${hora}h` : `${hora}h${String(minuto).padStart(2, "0")}`;
}

export function duracaoFalada(segundos: number): string {
  const h = Math.floor(segundos / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  const s = segundos % 60;
  const partes: string[] = [];
  if (h) partes.push(h === 1 ? "1 hora" : `${h} horas`);
  if (m) partes.push(m === 1 ? "1 minuto" : `${m} minutos`);
  if (s && !h) partes.push(s === 1 ? "1 segundo" : `${s} segundos`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : (partes[0] ?? "0 segundos");
}

/** Hora e minuto do relógio, a partir do ISO local. */
function agoraLocal(horaLocal?: string): { hora: number; minuto: number } | null {
  const m = /T(\d{2}):(\d{2})/.exec(horaLocal ?? "");
  return m ? { hora: Number(m[1]), minuto: Number(m[2]) } : null;
}

async function buscarJson(ctx: ContextoFerramentas, url: string): Promise<unknown> {
  const r = await (ctx.buscar ?? fetch)(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// ---- ferramentas do relógio ----

function alarme(args: Record<string, unknown>, tratamento: string): Resultado {
  const hora = numero(args.hora);
  const minuto = numero(args.minuto) ?? 0;
  if (hora === undefined || hora < 0 || hora > 23 || minuto < 0 || minuto > 59) {
    return { paraModelo: "erro: hora inválida. Pergunte a hora ao usuário." };
  }
  const rotulo = linha(args.rotulo, 60) || "Lyra";
  return {
    acao: { tipo: "alarme", hora, minuto, rotulo },
    paraModelo: "ok: o relógio vai marcar o alarme.",
    fala: `Pronto, ${tratamento}. Alarme para as ${horaFalada(hora, minuto)}.`,
  };
}

function timer(args: Record<string, unknown>, tratamento: string): Resultado {
  const segundos = numero(args.segundos);
  if (!segundos || segundos < 1 || segundos > 24 * 3600) {
    return { paraModelo: "erro: duração inválida (de 1 segundo a 24 horas)." };
  }
  const rotulo = linha(args.rotulo, 60) || "Lyra";
  return {
    acao: { tipo: "timer", segundos, rotulo },
    paraModelo: "ok: o relógio vai ligar o timer.",
    fala: `Timer de ${duracaoFalada(segundos)} ligado, ${tratamento}.`,
  };
}

/** Lembrete vira alarme com o texto como rótulo (o app de alarme do relógio é quem toca). */
export function lembrete(args: Record<string, unknown>, tratamento: string, horaLocal?: string): Resultado {
  const oQue = linha(args.texto, 60);
  if (!oQue) return { paraModelo: "erro: falta dizer do que lembrar." };
  const daqui = numero(args.daqui_minutos);
  let hora = numero(args.hora);
  let minuto = numero(args.minuto) ?? 0;

  if (daqui !== undefined) {
    if (daqui < 1 || daqui > 24 * 60) return { paraModelo: "erro: só consigo lembretes até 24 horas à frente." };
    const agora = agoraLocal(horaLocal);
    if (!agora) {
      // Sem a hora do relógio, um timer faz o mesmo papel.
      return {
        acao: { tipo: "timer", segundos: daqui * 60, rotulo: oQue },
        paraModelo: "ok: o relógio vai avisar.",
        fala: `Combinado, ${tratamento}. Te lembro daqui a ${duracaoFalada(daqui * 60)}.`,
      };
    }
    const total = agora.hora * 60 + agora.minuto + daqui;
    hora = Math.floor(total / 60) % 24;
    minuto = total % 60;
  }
  if (hora === undefined || hora < 0 || hora > 23 || minuto < 0 || minuto > 59) {
    return { paraModelo: "erro: falta o horário. Pergunte quando lembrar." };
  }
  return {
    acao: { tipo: "alarme", hora, minuto, rotulo: oQue },
    paraModelo: "ok: o relógio vai avisar no horário.",
    fala: `Combinado, ${tratamento}. Às ${horaFalada(hora, minuto)} eu te lembro: ${oQue}.`,
  };
}

function ligar(args: Record<string, unknown>, tratamento: string): Resultado {
  const contato = linha(args.contato, 60);
  if (!contato) return { paraModelo: "erro: falta o contato." };
  return {
    acao: { tipo: "ligar", contato },
    paraModelo: "ok: o relógio vai abrir a discagem; o usuário confirma.",
    fala: `Ligação para ${contato} pronta, ${tratamento}. É só confirmar.`,
  };
}

function mensagem(args: Record<string, unknown>, tratamento: string): Resultado {
  const contato = linha(args.contato, 60);
  const corpo = linha(args.texto, 500);
  if (!contato || !corpo) return { paraModelo: "erro: falta o contato ou o texto." };
  return {
    acao: { tipo: "mensagem", contato, texto: corpo },
    paraModelo: "ok: o relógio vai abrir a mensagem pronta; o usuário confirma o envio.",
    fala: `Mensagem para ${contato} pronta, ${tratamento}. Confira e envie.`,
  };
}

// ---- ferramentas do porteiro ----

const TEMPO: Record<number, string> = {
  0: "céu limpo", 1: "quase limpo", 2: "parcialmente nublado", 3: "nublado",
  45: "neblina", 48: "neblina",
  51: "garoa fraca", 53: "garoa", 55: "garoa forte", 56: "garoa gelada", 57: "garoa gelada",
  61: "chuva fraca", 63: "chuva", 65: "chuva forte", 66: "chuva gelada", 67: "chuva gelada",
  71: "neve fraca", 73: "neve", 75: "neve forte", 77: "neve",
  80: "pancadas de chuva fracas", 81: "pancadas de chuva", 82: "pancadas de chuva fortes",
  85: "neve", 86: "neve forte",
  95: "trovoadas", 96: "trovoadas com granizo", 99: "trovoadas com granizo",
};

const tempo = (codigo: unknown) => TEMPO[Number(codigo)] ?? "tempo variado";

async function clima(args: Record<string, unknown>, ctx: ContextoFerramentas): Promise<Resultado> {
  const cidade = linha(args.cidade, 80);
  let lat = ctx.local?.latitude;
  let lon = ctx.local?.longitude;
  let nome = ctx.local?.cidade ?? "sua região";

  if (cidade) {
    const g = (await buscarJson(
      ctx,
      `https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&format=json&name=${encodeURIComponent(cidade)}`,
    )) as { results?: Array<{ latitude: number; longitude: number; name: string; admin1?: string }> };
    const achou = g.results?.[0];
    if (!achou) return { paraModelo: `erro: não achei a cidade "${cidade}".` };
    lat = achou.latitude;
    lon = achou.longitude;
    nome = achou.admin1 ? `${achou.name}, ${achou.admin1}` : achou.name;
  }
  if (lat === undefined || lon === undefined) return { paraModelo: "erro: não sei onde o usuário está. Pergunte a cidade." };

  const p = (await buscarJson(
    ctx,
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=3` +
      "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
  )) as {
    current?: Record<string, number>;
    daily?: Record<string, number[]>;
  };
  const c = p.current ?? {};
  const d = p.daily ?? {};
  const dia = (i: number, nomeDia: string) =>
    `${nomeDia}: ${tempo(d.weather_code?.[i])}, mínima ${Math.round(d.temperature_2m_min?.[i])}°C, máxima ${Math.round(d.temperature_2m_max?.[i])}°C, chance de chuva ${d.precipitation_probability_max?.[i] ?? 0}%`;
  return {
    paraModelo: [
      `Local: ${nome}.`,
      `Agora: ${Math.round(c.temperature_2m)}°C, sensação ${Math.round(c.apparent_temperature)}°C, ${tempo(c.weather_code)}, umidade ${c.relative_humidity_2m}%, vento ${Math.round(c.wind_speed_10m)} km/h.`,
      `${dia(0, "Hoje")}.`,
      `${dia(1, "Amanhã")}.`,
      `${dia(2, "Depois de amanhã")}.`,
    ].join(" "),
  };
}

const MOEDAS: Record<string, string> = {
  DOLAR: "USD", DÓLAR: "USD", EURO: "EUR", LIBRA: "GBP", PESO: "ARS", BITCOIN: "BTC", ETHEREUM: "ETH", IENE: "JPY",
};

/** Cotação em reais: Coinbase (tempo real, tem cripto) e, se falhar, Frankfurter (Banco Central Europeu, diária). */
async function cotacao(args: Record<string, unknown>, ctx: ContextoFerramentas): Promise<Resultado> {
  const bruto = linha(args.moeda, 20).toUpperCase();
  const codigo = MOEDAS[bruto] ?? bruto;
  if (!/^[A-Z]{3,4}$/.test(codigo) || codigo === "BRL") return { paraModelo: "erro: moeda desconhecida." };
  const casas = (v: number) => (v >= 1000 ? 0 : 2);
  try {
    const d = (await buscarJson(ctx, `https://api.coinbase.com/v2/exchange-rates?currency=${codigo}`)) as {
      data?: { rates?: Record<string, string> };
    };
    const valor = Number(d.data?.rates?.BRL);
    if (valor > 0) return { paraModelo: `Agora: 1 ${codigo} = R$ ${valor.toFixed(casas(valor))}.` };
  } catch {
    // tenta a reserva
  }
  const f = (await buscarJson(ctx, `https://api.frankfurter.dev/v1/latest?base=${codigo}&symbols=BRL`)) as {
    date?: string;
    rates?: { BRL?: number };
  };
  const valor = Number(f.rates?.BRL);
  if (!(valor > 0)) return { paraModelo: `erro: sem cotação para ${codigo}.` };
  return { paraModelo: `Cotação oficial de ${f.date}: 1 ${codigo} = R$ ${valor.toFixed(casas(valor))}.` };
}

async function wikipedia(args: Record<string, unknown>, ctx: ContextoFerramentas): Promise<Resultado> {
  const assunto = linha(args.assunto, 100);
  if (!assunto) return { paraModelo: "erro: falta o assunto." };
  const dados = (await buscarJson(
    ctx,
    "https://pt.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1" +
      "&generator=search&gsrlimit=1&prop=extracts&exintro=1&explaintext=1&exsentences=4" +
      `&gsrsearch=${encodeURIComponent(assunto)}`,
  )) as { query?: { pages?: Array<{ title?: string; extract?: string }> } };
  const pagina = dados.query?.pages?.[0];
  if (!pagina?.extract) return { paraModelo: `Nada encontrado na Wikipédia sobre "${assunto}".` };
  return { paraModelo: `Wikipédia, "${pagina.title}": ${pagina.extract.slice(0, 1200)}` };
}

// ---- memória (Workers KV) ----

export async function lerFatos(env: Env): Promise<string[]> {
  if (!env.MEMORIA) return [];
  try {
    const lista = await env.MEMORIA.get<unknown>(CHAVE_FATOS, "json");
    return Array.isArray(lista) ? lista.filter((f): f is string => typeof f === "string").slice(-MAX_FATOS) : [];
  } catch {
    return [];
  }
}

async function guardarMemoria(args: Record<string, unknown>, ctx: ContextoFerramentas): Promise<Resultado> {
  const fato = linha(args.fato, MAX_FATO);
  if (!fato || !ctx.env.MEMORIA) return { paraModelo: "erro: nada para guardar." };
  const fatos = (await lerFatos(ctx.env)).filter((f) => f.toLowerCase() !== fato.toLowerCase());
  fatos.push(fato);
  await ctx.env.MEMORIA.put(CHAVE_FATOS, JSON.stringify(fatos.slice(-MAX_FATOS)));
  return { paraModelo: `ok: guardado "${fato}".` };
}

async function esquecerMemoria(args: Record<string, unknown>, ctx: ContextoFerramentas): Promise<Resultado> {
  const trecho = linha(args.trecho, 80).toLowerCase();
  if (!trecho || !ctx.env.MEMORIA) return { paraModelo: "erro: falta o que esquecer." };
  const fatos = await lerFatos(ctx.env);
  const ficam = fatos.filter((f) => !f.toLowerCase().includes(trecho));
  if (ficam.length === fatos.length) return { paraModelo: "Nenhum fato guardado tinha esse trecho." };
  await ctx.env.MEMORIA.put(CHAVE_FATOS, JSON.stringify(ficam));
  return { paraModelo: `ok: apaguei ${fatos.length - ficam.length} fato(s).` };
}

/** Roda uma ferramenta. Nunca lança: erro vira texto para o modelo explicar. */
export async function executar(
  nome: string,
  argsBrutos: unknown,
  ctx: ContextoFerramentas,
): Promise<Resultado> {
  let args: Record<string, unknown> = {};
  try {
    const a = typeof argsBrutos === "string" ? JSON.parse(argsBrutos || "{}") : argsBrutos;
    if (a && typeof a === "object" && !Array.isArray(a)) args = a as Record<string, unknown>;
  } catch {
    return { paraModelo: "erro: argumentos ilegíveis." };
  }
  const t = ctx.env.TRATAMENTO;
  try {
    switch (nome) {
      case "alarme": return alarme(args, t);
      case "timer": return timer(args, t);
      case "lembrete": return lembrete(args, t, ctx.horaLocal);
      case "ligar": return ligar(args, t);
      case "mensagem": return mensagem(args, t);
      case "clima": return await clima(args, ctx);
      case "cotacao": return await cotacao(args, ctx);
      case "wikipedia": return await wikipedia(args, ctx);
      case "guardar_memoria": return await guardarMemoria(args, ctx);
      case "esquecer_memoria": return await esquecerMemoria(args, ctx);
      default: return { paraModelo: `erro: ferramenta "${nome}" não existe.` };
    }
  } catch (e) {
    return { paraModelo: `erro: o serviço não respondeu (${e instanceof Error ? e.message : "falha"}). Diga que não conseguiu agora.` };
  }
}
