export interface Env {
  AI: Ai;

  /** Chave que o relógio manda no cabeçalho X-Lyra-Chave. Segredo: definido no painel da Cloudflare. */
  LYRA_CHAVE?: string;

  /** Chave do Azure AI Speech (voz Thalita oficial). Segredo opcional: sem ela o relógio usa a voz do Android. */
  AZURE_SPEECH_CHAVE?: string;
  /** Região do recurso do Azure AI Speech, ex.: brazilsouth, eastus. */
  AZURE_SPEECH_REGIAO?: string;

  /** Memória de longo prazo da Lyra (Workers KV). Opcional: sem ela, as ferramentas de memória somem. */
  MEMORIA?: KVNamespace;

  /** Modelo de conversa do Workers AI. */
  MODELO_IA: string;
  /** Voz do Azure. */
  VOZ: string;
  /** Como a Lyra chama o usuário. */
  TRATAMENTO: string;
  /** Endereço do APK do relógio (página /app redireciona para ele). */
  APK_URL: string;
}
