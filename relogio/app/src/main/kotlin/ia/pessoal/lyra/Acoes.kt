package ia.pessoal.lyra

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.AlarmClock
import android.provider.ContactsContract

/**
 * Executa no relógio o que o porteiro pediu, sempre pelos apps do próprio relógio:
 * alarme e timer pelo app de alarme; ligação e SMS só abrem a tela, e quem confirma é o usuário.
 * Nada fica rodando em segundo plano.
 */
class Acoes(private val tela: Activity) {

    /** Resultado de uma ação: null se deu certo, ou a frase para avisar o usuário. */
    fun executar(acao: Acao): String? = when (acao) {
        is Acao.Alarme -> abrir(
            Intent(AlarmClock.ACTION_SET_ALARM)
                .putExtra(AlarmClock.EXTRA_HOUR, acao.hora)
                .putExtra(AlarmClock.EXTRA_MINUTES, acao.minuto)
                .putExtra(AlarmClock.EXTRA_MESSAGE, acao.rotulo.ifEmpty { "Lyra" })
                .putExtra(AlarmClock.EXTRA_SKIP_UI, true),
            tela.getString(R.string.sem_app_alarme),
        )
        is Acao.Timer -> abrir(
            Intent(AlarmClock.ACTION_SET_TIMER)
                .putExtra(AlarmClock.EXTRA_LENGTH, acao.segundos)
                .putExtra(AlarmClock.EXTRA_MESSAGE, acao.rotulo.ifEmpty { "Lyra" })
                .putExtra(AlarmClock.EXTRA_SKIP_UI, true),
            tela.getString(R.string.sem_app_alarme),
        )
        is Acao.Ligar -> {
            val numero = numeroDe(acao.contato)
            if (numero == null) {
                tela.getString(R.string.contato_nao_achado, acao.contato)
            } else {
                abrir(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", numero, null)), tela.getString(R.string.sem_app_telefone))
            }
        }
        is Acao.Mensagem -> {
            // Sem número, abre o SMS com o texto e o usuário escolhe para quem.
            val numero = numeroDe(acao.contato) ?: ""
            abrir(
                Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", numero, null)).putExtra("sms_body", acao.texto),
                tela.getString(R.string.sem_app_sms),
            )
        }
    }

    /** Ligar e mensagem por nome precisam ler os contatos. */
    fun precisaDosContatos(acoes: List<Acao>): Boolean =
        !podeLerContatos() && acoes.any {
            val contato = (it as? Acao.Ligar)?.contato ?: (it as? Acao.Mensagem)?.contato
            contato != null && Contatos.numeroDito(contato) == null
        }

    private fun podeLerContatos() =
        tela.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

    private fun abrir(intent: Intent, seFalhar: String): String? = try {
        tela.startActivity(intent)
        null
    } catch (_: ActivityNotFoundException) {
        seFalhar
    } catch (_: SecurityException) {
        seFalhar
    }

    private fun numeroDe(contato: String): String? {
        Contatos.numeroDito(contato)?.let { return it }
        if (!podeLerContatos()) return null
        val lista = mutableListOf<Contatos.Contato>()
        val campos = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
        )
        try {
            tela.contentResolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, campos, null, null, null)?.use { c ->
                while (c.moveToNext() && lista.size < 5000) {
                    val nome = c.getString(0) ?: continue
                    val numero = c.getString(1) ?: continue
                    lista.add(Contatos.Contato(nome, numero))
                }
            }
        } catch (_: SecurityException) {
            return null
        }
        return Contatos.melhor(contato, lista)?.numero
    }
}
