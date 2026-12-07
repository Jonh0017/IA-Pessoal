package ia.pessoal.lyra

import android.content.Context
import java.net.URI
import java.net.URISyntaxException

/** Configuração guardada só no relógio (SharedPreferences privado do app). */
class Config(contexto: Context) {
    private val prefs = contexto.getSharedPreferences("lyra", Context.MODE_PRIVATE)

    var endereco: String
        get() = prefs.getString("endereco", null) ?: BuildConfig.ENDERECO_PADRAO
        set(valor) = prefs.edit().putString("endereco", valor).apply()

    var chave: String
        get() = prefs.getString("chave", "") ?: ""
        set(valor) = prefs.edit().putString("chave", valor).apply()

    var ouvirAoAbrir: Boolean
        get() = prefs.getBoolean("ouvir_ao_abrir", true)
        set(valor) = prefs.edit().putBoolean("ouvir_ao_abrir", valor).apply()

    val pronta: Boolean
        get() = normalizarEndereco(endereco) != null && chave.isNotBlank()

    companion object {
        /**
         * Aceita "lyra.nome.workers.dev" ou "https://lyra.nome.workers.dev/".
         * Devolve só o https sem barra no fim, ou null se não servir.
         */
        fun normalizarEndereco(texto: String): String? {
            var t = texto.trim()
            if (t.isEmpty()) return null
            if (!t.contains("://")) t = "https://$t"
            if (!t.startsWith("https://", ignoreCase = true)) return null
            t = "https://" + t.substring(8).trimEnd('/')
            return try {
                val uri = URI(t)
                if (uri.host.isNullOrBlank() || !uri.host.contains('.')) return null
                if (uri.rawQuery != null || uri.rawFragment != null || uri.userInfo != null) return null
                t
            } catch (_: URISyntaxException) {
                null
            }
        }
    }
}
