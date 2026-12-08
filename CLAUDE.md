# Lyra — regras do projeto

Assistente de voz para relógio Android. O relógio só grava e toca. Quem ouve, pensa e fala é o porteiro na Cloudflare.

## Mapa

- `porteiro/`: Cloudflare Worker em TypeScript. `src/lyra.ts` é a persona, `src/ia.ts` usa Whisper e o modelo de linguagem, `src/voz.ts` usa o Azure Speech, `src/index.ts` tem as rotas e a chave.
- `relogio/`: app Android em Kotlin com Views, sem AndroidX nem bibliotecas externas. minSdk 26 (Android 8.0): relógios desse tipo às vezes rodam um Android mais antigo que o anunciado. O CI assina com v1 + v2.
  - A lógica pura fica em `Audio.kt`, `Protocolo.kt` e `Config.kt`, com testes JVM em `app/src/test`.
  - O que depende do Android fica em `Gravador.kt`, `Voz.kt`, `Porteiro.kt` e nas Activities.
- `.github/workflows/lyra.yml`: testes dos dois lados. No `main`, publica o `lyra.apk` na Release `relogio`.

## Comandos

```bash
cd porteiro && npm run check          # tipos + testes (vitest)
cd relogio && ./gradlew testDebugUnitTest lintDebug assembleRelease
```

Antes de dar algo por pronto, os dois precisam passar, e o lint tem que dar "No issues found".

## Modelos (testados em dez/2026)

- Conversa: `@cf/google/gemma-4-26b-a4b-it`. Fala natural, acerta contas e é o mais barato. Reserva: `@cf/mistralai/mistral-small-3.1-24b-instruct`. O `qwen3-30b-a3b-fp8` foi aposentado pela Cloudflare.
- Ouvido: `@cf/openai/whisper-large-v3-turbo`, sem `initial_prompt` (deixava mais lento). O Nova-3 acerta igual, mas custa 10× mais.
- Testes manuais no `workers.dev`: mande um User-Agent de navegador ou Android. O padrão do Python leva o erro 1010 da Cloudflare.

## Regras

- **Repositório público.** Nunca coloque no código, no APK, nos commits ou nos testes:
  - segredos (chaves, tokens, keystore);
  - dados pessoais do dono (nome, e-mail, cidade, usuário do Windows).

  Segredos ficam só nos segredos da Cloudflare (`LYRA_CHAVE`, `AZURE_SPEECH_CHAVE`) e do GitHub Actions.
- **Custo zero.** Use só planos gratuitos e nada que prenda a uma assinatura. Toda peça de nuvem precisa ter uma alternativa.
- **Leve no relógio.** Nada de processamento pesado, serviço em segundo plano ou biblioteca grande no app.
- **Voz.**
  - Use só a Azure Speech oficial (plano F0) ou a voz do relógio.
  - Não use nem imite o serviço "Read Aloud" do Edge, que é protegido.
  - Não clone a voz de ninguém.
- **Persona sem marcas.** Os traços da Lyra (leal, eficiente, humor seco) ficam na persona. Não cite nomes nem marcas de personagens de terceiros.
- **Língua.** Código, nomes, mensagens e documentação em português do Brasil. As respostas da Lyra viram voz: sem listas, emojis ou links.
- **Honestidade.** Enquanto não houver ferramentas reais, a Lyra nunca diz que fez algo, como marcar ou enviar.
- **Mudanças no `main`** vão por ramo e PR. Publicar, apagar ou enviar algo para fora pede confirmação do dono.
