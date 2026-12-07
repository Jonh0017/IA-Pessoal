# Lyra — IA pessoal de voz no relógio

A Lyra é uma assistente de voz para relógio Android. Você toca, fala, e ela responde em voz natural, em português do Brasil.

O relógio só grava e toca. Todo o trabalho pesado (ouvir, pensar, falar) acontece fora dele, então o relógio não esquenta nem gasta bateria à toa.

**Custo: zero.** Tudo roda em planos gratuitos, sem assinatura. Se um serviço sair do ar ou começar a cobrar, a peça é trocada sem mexer no resto.

## Como funciona

```mermaid
flowchart LR
    R["Relógio<br/>(app Lyra, 75 KB)"] -- "áudio WAV + chave" --> P["Porteiro<br/>Cloudflare Worker"]
    P -- "Whisper (ouvir)" --> AI["Workers AI"]
    P -- "modelo de linguagem (pensar)" --> AI
    P -. "voz neural (opcional)" .-> AZ["Azure Speech F0"]
    P -- "texto + voz" --> R
```

| Parte | O que faz | Onde roda | Custo |
|---|---|---|---|
| `relogio/` | Grava a voz, mostra a resposta e fala. Kotlin, sem bibliotecas externas. | Relógio, Android 9 ou mais novo | — |
| `porteiro/` | Confere a chave, transcreve com Whisper e responde com um modelo aberto. TypeScript. | Cloudflare Workers | Grátis (10 mil neurônios/dia ≈ mil conversas) |
| Voz da nuvem | Voz neural `pt-BR-ThalitaMultilingualNeural`. | Azure Speech, plano F0 | Grátis (500 mil caracteres/mês) |
| Voz reserva | Voz do próprio relógio, quando a voz da nuvem não estiver ligada. | Relógio | — |

### A personalidade

Leal, calma, eficiente e com humor seco na medida. Ela vai direto ao ponto, antecipa o próximo passo e responde em uma a três frases. Afinal, a resposta vira voz num relógio.

## Montar a sua

### 1. Porteiro na Cloudflare

```bash
cd porteiro
npm ci
npx wrangler login
npx wrangler deploy
```

Depois, no painel da Cloudflare, abra **Workers & Pages → lyra → Settings → Variables and Secrets** e crie o segredo `LYRA_CHAVE`. Use um número longo, de 12 dígitos ou mais. Ele é a senha do relógio.

Para conferir, abra `https://lyra.SEU-SUBDOMINIO.workers.dev/saude`.

**Voz da nuvem (opcional).** Crie um recurso *Speech* no plano F0 do Azure e adicione:

- o segredo `AZURE_SPEECH_CHAVE`;
- a variável `AZURE_SPEECH_REGIAO`, por exemplo `brazilsouth`.

Sem isso, a Lyra usa a voz do relógio.

### 2. App no relógio

1. No navegador do relógio, abra `https://lyra.SEU-SUBDOMINIO.workers.dev/app`. Ele baixa o `lyra.apk` mais recente das [Releases](../../releases/latest).
2. Instale o APK. Talvez precise permitir a instalação de fontes desconhecidas.
3. Na primeira abertura, digite o endereço do porteiro e a chave, depois toque em **Salvar e testar**.
4. Toque no botão e fale. Ela para de ouvir sozinha quando você termina de falar.

O endereço também pode vir já preenchido no APK. Para isso, crie a variável de repositório `LYRA_ENDERECO` em **Settings → Secrets and variables → Actions → Variables**.

## Desenvolvimento

| Onde | Comando | O que faz |
|---|---|---|
| `porteiro/` | `npm run check` | Tipos e testes |
| `porteiro/` | `npm run dev` | Porteiro local, em `localhost:8787` |
| `relogio/` | `./gradlew testDebugUnitTest lintDebug assembleRelease` | Testes, lint e APK |

O GitHub Actions roda tudo isso a cada mudança. No ramo `main`, ele também publica o APK na Release `relogio`.

**Assinatura do APK.** Para que cada versão nova instale por cima da anterior, crie dois segredos no repositório:

- `LYRA_KEYSTORE_B64`: o arquivo `.jks` em base64;
- `LYRA_KEYSTORE_SENHA`: a senha desse arquivo. O apelido da chave deve ser `lyra`.

Sem eles, o APK sai com a assinatura de depuração.

### Rotas do porteiro

| Rota | Chave? | Para quê |
|---|---|---|
| `GET /saude` | não | Estado: versão, modelo e voz. Não mostra segredos. |
| `GET /app` | não | Redireciona para o APK mais recente. |
| `GET /confere` | sim | Só confere a chave. Não gasta IA. |
| `POST /conversa` | sim | `{audio_base64 \| texto, hora_local?, historico?}` → `{ouvi, resposta, ms}` |
| `POST /voz` | sim | `{texto}` → `audio/mpeg`. Responde 503 se a voz da nuvem estiver desligada. |

## Próximos passos

- **Fase PC:** um computador com GPU se conecta ao porteiro, sem abrir portas, para usar modelos maiores e uma voz local. Quando o PC estiver desligado, a nuvem continua respondendo.
- Ferramentas reais: lembretes, agenda e clima. Até lá, a Lyra nunca finge que fez algo.

## Licença

[MIT](LICENSE). Use, copie e adapte à vontade, mantendo o aviso de copyright.
