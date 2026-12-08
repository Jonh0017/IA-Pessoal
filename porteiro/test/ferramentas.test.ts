import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { definicoes, duracaoFalada, executar, lembrete } from "../src/ferramentas";
import { chamadasDaResposta, responder } from "../src/ia";
import worker from "../src/index";

type Run = (modelo: string, entrada: Record<string, unknown>) => unknown;

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    kv: {
      get: vi.fn(async (k: string, tipo?: string) => {
        const v = dados.get(k);
        return v === undefined ? null : tipo === "json" ? JSON.parse(v) : v;
      }),
      put: vi.fn(async (k: string, v: string) => void dados.set(k, v)),
    } as unknown as KVNamespace,
  };
}

function envFalso(run: Run, extra: Partial<Env> = {}): Env {
  return {
    AI: { run: vi.fn(async (m: string, e: Record<string, unknown>) => run(m, e)) } as unknown as Ai,
    LYRA_CHAVE: "123456789012",
    MODELO_IA: "@cf/google/gemma-4-26b-a4b-it",
    VOZ: "pt-BR-ThalitaMultilingualNeural",
    TRATAMENTO: "Chefe",
    APK_URL: "https://example.com/lyra.apk",
    ...extra,
  };
}

/** Resposta do modelo pedindo ferramentas, no formato do Workers AI. */
function pede(...chamadas: Array<[string, Record<string, unknown>]>) {
  return {
    choices: [{
      message: {
        content: null,
        tool_calls: chamadas.map(([name, args], i) => ({
          id: `c${i}`, type: "function", function: { name, arguments: JSON.stringify(args) },
        })),
      },
    }],
  };
}
const diz = (texto: string) => ({ choices: [{ message: { content: texto } }] });

function respostaJson(dados: unknown) {
  return new Response(JSON.stringify(dados), { headers: { "Content-Type": "application/json" } });
}

describe("ferramentas do relógio", () => {
  const env = envFalso(() => "");

  it("alarme vira ação com frase pronta", async () => {
    const r = await executar("alarme", '{"hora":7,"minuto":15,"rotulo":"Acordar"}', { env });
    expect(r.acao).toEqual({ tipo: "alarme", hora: 7, minuto: 15, rotulo: "Acordar" });
    expect(r.fala).toBe("Pronto, Chefe. Alarme para as 7h15.");
  });

  it("recusa hora impossível sem gerar ação", async () => {
    const r = await executar("alarme", { hora: 25, minuto: 0 }, { env });
    expect(r.acao).toBeUndefined();
    expect(r.paraModelo).toMatch(/^erro/);
  });

  it("timer fala a duração por extenso", async () => {
    const r = await executar("timer", { segundos: 330 }, { env });
    expect(r.acao).toEqual({ tipo: "timer", segundos: 330, rotulo: "Lyra" });
    expect(duracaoFalada(3660)).toBe("1 hora e 1 minuto");
    expect(r.fala).toContain("5 minutos e 30 segundos");
  });

  it("lembrete relativo usa a hora do relógio e vira a meia-noite", () => {
    const r = lembrete({ texto: "tirar o bolo", daqui_minutos: 40 }, "Chefe", "2026-12-08T23:50:00-03:00");
    expect(r.acao).toEqual({ tipo: "alarme", hora: 0, minuto: 30, rotulo: "tirar o bolo" });
  });

  it("lembrete relativo sem hora do relógio vira timer; acima de 24 h é recusado", () => {
    expect(lembrete({ texto: "x", daqui_minutos: 10 }, "Chefe").acao).toEqual({ tipo: "timer", segundos: 600, rotulo: "x" });
    expect(lembrete({ texto: "x", daqui_minutos: 3000 }, "Chefe").acao).toBeUndefined();
  });

  it("ligar e mensagem só abrem a tela para o usuário confirmar", async () => {
    const l = await executar("ligar", { contato: "Maria" }, { env });
    const m = await executar("mensagem", { contato: "Maria", texto: "Chego em 10" }, { env });
    expect(l.acao).toEqual({ tipo: "ligar", contato: "Maria" });
    expect(m.acao).toEqual({ tipo: "mensagem", contato: "Maria", texto: "Chego em 10" });
    expect(m.fala).toContain("Confira e envie");
  });

  it("argumento ilegível e ferramenta desconhecida viram erro, sem lançar", async () => {
    expect((await executar("alarme", "{quebrado", { env })).paraModelo).toMatch(/^erro/);
    expect((await executar("hackear", {}, { env })).paraModelo).toMatch(/^erro/);
  });
});

describe("ferramentas do porteiro", () => {
  const env = envFalso(() => "");

  it("clima procura a cidade e resume a previsão", async () => {
    const buscar = vi.fn(async (url: string) =>
      url.includes("geocoding")
        ? respostaJson({ results: [{ latitude: -3.1, longitude: -60.0, name: "Manaus", admin1: "Amazonas" }] })
        : respostaJson({
            current: { temperature_2m: 18.4, apparent_temperature: 17, weather_code: 61, wind_speed_10m: 9, relative_humidity_2m: 80 },
            daily: {
              weather_code: [61, 3, 0], temperature_2m_min: [14, 13, 12],
              temperature_2m_max: [21, 23, 25], precipitation_probability_max: [80, 20, 0],
            },
          }),
    ) as unknown as typeof fetch;
    const r = await executar("clima", { cidade: "Manaus" }, { env, buscar });
    expect(r.paraModelo).toContain("Manaus, Amazonas");
    expect(r.paraModelo).toContain("Agora: 18°C");
    expect(r.paraModelo).toContain("chuva fraca");
    expect(r.paraModelo).toContain("Amanhã: nublado");
    expect(String((buscar as unknown as ReturnType<typeof vi.fn>).mock.calls[1][0])).toContain("latitude=-3.1");
  });

  it("clima sem cidade usa a região do pedido e, sem ela, pede a cidade", async () => {
    const buscar = vi.fn(async () => respostaJson({ current: {}, daily: {} })) as unknown as typeof fetch;
    const r = await executar("clima", {}, { env, buscar, local: { latitude: 1, longitude: 2, cidade: "Recife" } });
    expect(r.paraModelo).toContain("Local: Recife.");
    expect((await executar("clima", {}, { env, buscar })).paraModelo).toMatch(/Pergunte a cidade/);
  });

  it("cotação entende o nome da moeda", async () => {
    const buscar = vi.fn(async (url: string) => {
      expect(url).toContain("currency=USD");
      return respostaJson({ data: { currency: "USD", rates: { BRL: "5.4321", EUR: "0.9" } } });
    }) as unknown as typeof fetch;
    const r = await executar("cotacao", { moeda: "dólar" }, { env, buscar });
    expect(r.paraModelo).toBe("Agora: 1 USD = R$ 5.43.");
  });

  it("cotação usa a reserva quando a principal falha", async () => {
    const buscar = vi.fn(async (url: string) =>
      url.includes("coinbase") ? new Response("", { status: 429 }) : respostaJson({ date: "2026-12-08", rates: { BRL: 6.2 } }),
    ) as unknown as typeof fetch;
    const r = await executar("cotacao", { moeda: "EUR" }, { env, buscar });
    expect(r.paraModelo).toBe("Cotação oficial de 2026-12-08: 1 EUR = R$ 6.20.");
  });

  it("wikipédia devolve o resumo e avisa quando não acha", async () => {
    const achou = vi.fn(async () =>
      respostaJson({ query: { pages: [{ title: "Santos Dumont", extract: "Alberto Santos-Dumont foi um aeronauta." }] } }),
    ) as unknown as typeof fetch;
    expect((await executar("wikipedia", { assunto: "santos dumont" }, { env, buscar: achou })).paraModelo).toContain("aeronauta");
    const nada = vi.fn(async () => respostaJson({})) as unknown as typeof fetch;
    expect((await executar("wikipedia", { assunto: "xyz" }, { env, buscar: nada })).paraModelo).toContain("Nada encontrado");
  });

  it("serviço fora do ar vira erro para o modelo explicar", async () => {
    const caiu = vi.fn(async () => new Response("", { status: 502 })) as unknown as typeof fetch;
    expect((await executar("cotacao", { moeda: "EUR" }, { env, buscar: caiu })).paraModelo).toContain("não respondeu");
  });

  it("memória guarda, não duplica e esquece", async () => {
    const { kv, dados } = kvFalso();
    const comMemoria = envFalso(() => "", { MEMORIA: kv });
    await executar("guardar_memoria", { fato: "Gosta de café." }, { env: comMemoria });
    await executar("guardar_memoria", { fato: "gosta de café." }, { env: comMemoria });
    await executar("guardar_memoria", { fato: "Tem um cachorro chamado Thor." }, { env: comMemoria });
    expect(JSON.parse(dados.get("fatos")!)).toEqual(["gosta de café.", "Tem um cachorro chamado Thor."]);
    await executar("esquecer_memoria", { trecho: "cachorro" }, { env: comMemoria });
    expect(JSON.parse(dados.get("fatos")!)).toEqual(["gosta de café."]);
  });

  it("sem KV as ferramentas de memória não aparecem", () => {
    const nomes = (e: Env) => definicoes(e).map((d) => d.function.name);
    expect(nomes(env)).not.toContain("guardar_memoria");
    expect(nomes(envFalso(() => "", { MEMORIA: kvFalso().kv }))).toContain("guardar_memoria");
  });
});

describe("laço de ferramentas", () => {
  it("lê tool_calls nos dois formatos", () => {
    expect(chamadasDaResposta(pede(["clima", {}]))).toHaveLength(1);
    expect(chamadasDaResposta({ tool_calls: [{ function: { name: "x" } }] })).toHaveLength(1);
    expect(chamadasDaResposta(diz("oi"))).toHaveLength(0);
  });

  it("ação do relógio responde com a frase pronta, sem segunda ida ao modelo", async () => {
    const env = envFalso(() => pede(["alarme", { hora: 6, minuto: 0 }]));
    const r = await responder(env, { tratamento: "Chefe" }, [], "me acorda às seis");
    expect(r.acoes).toEqual([{ tipo: "alarme", hora: 6, minuto: 0, rotulo: "Lyra" }]);
    expect(r.resposta).toBe("Pronto, Chefe. Alarme para as 6h.");
    expect((env.AI.run as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it("consulta volta ao modelo com o resultado e ele responde", async () => {
    const chamadas: Array<Record<string, unknown>> = [];
    const env = envFalso((_m, e) => {
      chamadas.push(e);
      return chamadas.length === 1 ? pede(["cotacao", { moeda: "USD" }]) : diz("O dólar está em **cinco e quarenta**, Chefe.");
    });
    const buscar = vi.fn(async () => respostaJson({ data: { rates: { BRL: "5.40" } } })) as unknown as typeof fetch;
    const r = await responder(env, { tratamento: "Chefe" }, [], "quanto tá o dólar?", { buscar });
    expect(r.resposta).toBe("O dólar está em cinco e quarenta, Chefe.");
    expect(r.ferramentas).toEqual(["cotacao"]);
    const msgs = chamadas[1].messages as Array<Record<string, unknown>>;
    expect(msgs.at(-2)?.role).toBe("assistant");
    expect(msgs.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c0", name: "cotacao" });
    expect(String(msgs.at(-1)?.content)).toContain("R$ 5.40");
  });

  it("erro numa ação do relógio volta ao modelo para ele perguntar", async () => {
    let n = 0;
    const env = envFalso(() => (++n === 1 ? pede(["mensagem", { contato: "Ana" }]) : diz("O que eu escrevo pra Ana?")));
    const r = await responder(env, { tratamento: "Chefe" }, [], "manda mensagem pra Ana");
    expect(r.acoes).toEqual([]);
    expect(r.resposta).toBe("O que eu escrevo pra Ana?");
  });

  it("não fica em laço infinito: na última rodada tira as ferramentas", async () => {
    const entradas: Array<Record<string, unknown>> = [];
    const env = envFalso((_m, e) => {
      entradas.push(e);
      return e.tools ? pede(["wikipedia", { assunto: "x" }]) : diz("Não achei nada, Chefe.");
    });
    const buscar = vi.fn(async () => respostaJson({})) as unknown as typeof fetch;
    const r = await responder(env, { tratamento: "Chefe" }, [], "pesquisa x", { buscar });
    expect(entradas).toHaveLength(4);
    expect(entradas.at(-1)?.tools).toBeUndefined();
    expect(r.resposta).toBe("Não achei nada, Chefe.");
  });

  it("/conversa devolve as ações para o relógio", async () => {
    const env = envFalso(() => pede(["timer", { segundos: 600, rotulo: "Macarrão" }]));
    const req = new Request("https://lyra.test/conversa", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lyra-Chave": "123456789012" },
      body: JSON.stringify({ texto: "timer de dez minutos pro macarrão", acoes: true }),
    });
    const d = (await (await worker.fetch(req, env)).json()) as Record<string, unknown>;
    expect(d.acoes).toEqual([{ tipo: "timer", segundos: 600, rotulo: "Macarrão" }]);
    expect(d.resposta).toBe("Timer de 10 minutos ligado, Chefe.");
  });

  it("app antigo (sem acoes: true) não recebe ferramentas do relógio", async () => {
    const entradas: Array<Record<string, unknown>> = [];
    const env = envFalso((_m, e) => (entradas.push(e), diz("Ainda não consigo, Chefe.")));
    const req = new Request("https://lyra.test/conversa", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lyra-Chave": "123456789012" },
      body: JSON.stringify({ texto: "me acorda às seis" }),
    });
    const d = (await (await worker.fetch(req, env)).json()) as Record<string, unknown>;
    const nomes = (entradas[0].tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(nomes).not.toContain("alarme");
    expect(nomes).toContain("clima");
    expect(String((entradas[0].messages as Array<{ content: string }>)[0].content)).toContain("falta atualizar o app");
    expect(d.acoes).toEqual([]);
  });
});
