package ia.pessoal.lyra

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Fala com o porteiro na Cloudflare. Chamar sempre fora da thread principal.
 * Lança ErroPorteiro (resposta de erro) ou IOException (sem rede).
 */
class Porteiro(private val endereco: String, private val chave: String) {

    /** Estado do porteiro; não precisa de chave. */
    fun saude(): JSONObject = JSONObject(texto(pedir("GET", "/saude", null, autenticar = false)))

    /** Só confere se a chave vale; não gasta IA. */
    fun confere() {
        pedir("GET", "/confere", null, autenticar = true)
    }

    fun conversa(corpoJson: String): Resposta =
        Protocolo.lerConversa(texto(pedir("POST", "/conversa", corpoJson, autenticar = true)))

    /** MP3 com a voz da nuvem. 503 quer dizer: use a voz do relógio. */
    fun voz(textoParaFalar: String): ByteArray =
        pedir("POST", "/voz", Protocolo.corpoVoz(textoParaFalar), autenticar = true)

    private fun pedir(metodo: String, caminho: String, corpo: String?, autenticar: Boolean): ByteArray {
        val conexao = URL(endereco + caminho).openConnection() as HttpURLConnection
        try {
            conexao.requestMethod = metodo
            conexao.connectTimeout = 10_000
            conexao.readTimeout = 45_000
            conexao.useCaches = false
            conexao.setRequestProperty("Accept", "application/json, audio/mpeg")
            if (autenticar) conexao.setRequestProperty("X-Lyra-Chave", chave)
            if (corpo != null) {
                val bytes = corpo.toByteArray(Charsets.UTF_8)
                conexao.doOutput = true
                conexao.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conexao.setFixedLengthStreamingMode(bytes.size)
                conexao.outputStream.use { it.write(bytes) }
            }
            val status = conexao.responseCode
            val ok = status in 200..299
            val dados = (if (ok) conexao.inputStream else conexao.errorStream)?.use { it.readBytes() } ?: ByteArray(0)
            if (!ok) throw ErroPorteiro(status, Protocolo.mensagemDeErro(status, texto(dados)))
            return dados
        } catch (e: ErroPorteiro) {
            throw e
        } catch (e: IOException) {
            throw e
        } catch (e: RuntimeException) {
            // JSON quebrado ou endereço mal formado: trata como falha de conexão.
            throw IOException(e)
        } finally {
            conexao.disconnect()
        }
    }

    private fun texto(bytes: ByteArray) = String(bytes, Charsets.UTF_8)
}
