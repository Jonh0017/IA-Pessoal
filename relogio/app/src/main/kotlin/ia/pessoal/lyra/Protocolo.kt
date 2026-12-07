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

data class Resposta(val ouvi: String, val resposta: String)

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
        return JSONObject().put("hora_local", horaLocal).put("historico", lista)
    }

    fun lerConversa(json: String): Resposta {
        val dados = JSONObject(json)
        return Resposta(dados.optString("ouvi").trim(), dados.optString("resposta").trim())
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
