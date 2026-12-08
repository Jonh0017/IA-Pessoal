package ia.pessoal.lyra

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Base64

data class Fala(val papel: String, val texto: String) {
    companion object {
        const val USUARIO = "usuario"
        const val LYRA = "lyra"
    }
}

data class Resposta(val ouvi: String, val resposta: String, val acoes: List<Acao> = emptyList())

/** O que o porteiro pede para o relógio fazer. */
sealed class Acao {
    data class Alarme(val hora: Int, val minuto: Int, val rotulo: String) : Acao()
    data class Timer(val segundos: Int, val rotulo: String) : Acao()
    data class Ligar(val contato: String) : Acao()
    data class Mensagem(val contato: String, val texto: String) : Acao()

    /** Ligar e mensagem abrem outra tela: esperam a Lyra terminar de falar. */
    val abreOutraTela: Boolean get() = this is Ligar || this is Mensagem

    companion object {
        /** Lê uma ação; ignora tipo desconhecido ou valor fora da faixa. */
        fun ler(o: JSONObject): Acao? = when (o.optString("tipo")) {
            "alarme" -> {
                val h = o.optInt("hora", -1)
                val m = o.optInt("minuto", -1)
                if (h in 0..23 && m in 0..59) Alarme(h, m, o.optString("rotulo").take(60)) else null
            }
            "timer" -> o.optInt("segundos", 0).takeIf { it in 1..86_400 }?.let { Timer(it, o.optString("rotulo").take(60)) }
            "ligar" -> o.optString("contato").trim().takeIf { it.isNotEmpty() }?.let { Ligar(it) }
            "mensagem" -> {
                val c = o.optString("contato").trim()
                if (c.isNotEmpty()) Mensagem(c, o.optString("texto").trim()) else null
            }
            else -> null
        }
    }
}

/** Acha o telefone de um contato pelo nome falado, sem ligar para acento nem maiúscula. */
object Contatos {
    data class Contato(val nome: String, val numero: String)

    fun normalizar(texto: String): String =
        java.text.Normalizer.normalize(texto, java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
            .lowercase()
            .replace(Regex("[^a-z0-9 ]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

    /** Se o que foi dito já é um número, devolve só os dígitos (com + no começo, se tiver). */
    fun numeroDito(texto: String): String? {
        val digitos = texto.filter { it.isDigit() }
        if (digitos.length < 3 || digitos.length * 2 < texto.count { !it.isWhitespace() }) return null
        return (if (texto.trim().startsWith("+")) "+" else "") + digitos
    }

    /** Nome igual; depois começa com; depois contém a palavra. Empate no mesmo nível: o mais curto. */
    fun melhor(pedido: String, contatos: List<Contato>): Contato? {
        val alvo = normalizar(pedido.replace(Regex("^((o|a|meu|minha|pro|pra|para)\\s+)+", RegexOption.IGNORE_CASE), ""))
        if (alvo.isEmpty()) return null
        val comNome = contatos.map { it to normalizar(it.nome) }.filter { it.second.isNotEmpty() }
        val niveis = listOf<(String) -> Boolean>(
            { it == alvo },
            { it.startsWith("$alvo ") },
            { " $it ".contains(" $alvo ") },
        )
        for (nivel in niveis) {
            comNome.filter { nivel(it.second) }.minByOrNull { it.second.length }?.let { return it.first }
        }
        return null
    }
}

/** Erro vindo do porteiro, já com uma mensagem boa para mostrar no relógio. */
class ErroPorteiro(val status: Int, mensagem: String) : Exception(mensagem)

/**
 * Lembra as últimas falas para a conversa ter contexto.
 * Depois de 15 minutos parado, começa do zero.
 */
class Historico(
    private val limite: Int = 8,
    private val validadeMs: Long = 15 * 60_000L,
    private val relogio: () -> Long = System::currentTimeMillis,
) {
    private val falas = ArrayDeque<Fala>()
    private var ultimaVez = 0L

    @Synchronized
    fun adicionar(papel: String, texto: String) {
        val t = texto.trim()
        if (t.isEmpty()) return
        expirar()
        falas.addLast(Fala(papel, t.take(500)))
        while (falas.size > limite) falas.removeFirst()
        ultimaVez = relogio()
    }

    @Synchronized
    fun lista(): List<Fala> {
        expirar()
        return falas.toList()
    }

    @Synchronized
    fun limpar() = falas.clear()

    private fun expirar() {
        if (falas.isNotEmpty() && relogio() - ultimaVez > validadeMs) falas.clear()
    }
}

/** Formato das mensagens trocadas com o porteiro (sem nada de Android, para testar fácil). */
object Protocolo {
    private val formatoHora = DateTimeFormatter.ISO_OFFSET_DATE_TIME

    fun horaLocal(agora: ZonedDateTime = ZonedDateTime.now()): String =
        agora.truncatedTo(ChronoUnit.SECONDS).format(formatoHora)

    fun corpoConversaAudio(wav: ByteArray, horaLocal: String, historico: List<Fala>): String =
        base(horaLocal, historico).put("audio_base64", Base64.getEncoder().encodeToString(wav)).toString()

    fun corpoConversaTexto(texto: String, horaLocal: String, historico: List<Fala>): String =
        base(horaLocal, historico).put("texto", texto).toString()

    fun corpoVoz(texto: String): String = JSONObject().put("texto", texto).toString()

    private fun base(horaLocal: String, historico: List<Fala>): JSONObject {
        val lista = JSONArray()
        historico.forEach { lista.put(JSONObject().put("papel", it.papel).put("texto", it.texto)) }
        // "acoes": true avisa o porteiro que este app sabe marcar alarme, timer, ligar e mandar mensagem.
        return JSONObject().put("hora_local", horaLocal).put("historico", lista).put("acoes", true)
    }

    fun lerConversa(json: String): Resposta {
        val dados = JSONObject(json)
        val lista = dados.optJSONArray("acoes")
        val acoes = (0 until (lista?.length() ?: 0)).mapNotNull { i -> lista?.optJSONObject(i)?.let(Acao::ler) }
        return Resposta(dados.optString("ouvi").trim(), dados.optString("resposta").trim(), acoes)
    }

    /** Mensagem curta, em português, para cada tipo de erro. */
    fun mensagemDeErro(status: Int, corpo: String): String {
        val doPorteiro = try {
            JSONObject(corpo).optString("erro").trim()
        } catch (_: JSONException) {
            ""
        }
        return when {
            status == 401 -> "Chave recusada. Confira nas configurações."
            status == 404 -> "Endereço errado: o porteiro não conhece essa rota."
            status == 429 -> "Limite do dia atingido. Tente mais tarde."
            doPorteiro.isNotEmpty() -> doPorteiro.trimEnd('.').replaceFirstChar { it.uppercase() } + "."
            status >= 500 -> "A Lyra tropeçou do outro lado. Tente de novo."
            else -> "Erro $status do porteiro."
        }
    }
}
