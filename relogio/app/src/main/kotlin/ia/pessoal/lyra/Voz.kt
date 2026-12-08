package ia.pessoal.lyra

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale

/**
 * Toca a resposta: o MP3 da voz da nuvem quando existe, senão a voz do próprio relógio (pt-BR).
 * aoTerminar é chamado na thread principal, uma vez por fala.
 */
class Voz(contexto: Context, private val aoTerminar: () -> Unit) {
    private val principal = Handler(Looper.getMainLooper())
    private val audio = contexto.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val atributos = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANT)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
    private val foco = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(atributos)
        .build()

    private var player: MediaPlayer? = null
    private var tts: TextToSpeech? = null
    private var ttsPronto = false
    private var ttsFalhou = false
    /** Fala pedida antes de a voz do relógio terminar de ligar (id e texto). */
    private var pendente: Pair<Int, String>? = null
    private var falaAtual = 0

    init {
        tts = TextToSpeech(contexto.applicationContext) { status ->
            principal.post {
                if (status == TextToSpeech.SUCCESS) {
                    tts?.setAudioAttributes(atributos)
                    tts?.setLanguage(Locale.forLanguageTag("pt-BR"))
                    escolherMelhorVoz()
                    ttsPronto = true
                } else {
                    ttsFalhou = true
                }
                // A primeira resposta pode chegar antes de a voz ligar: fala agora.
                pendente?.let { (id, texto) ->
                    pendente = null
                    if (id == falaAtual) falarAgora(id, texto)
                }
            }
        }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}

            override fun onDone(id: String?) {
                principal.post { terminou(id) }
            }

            @Deprecated("Exigido pela API antiga")
            override fun onError(id: String?) {
                principal.post { terminou(id) }
            }

            override fun onError(id: String?, codigo: Int) {
                principal.post { terminou(id) }
            }
        })
    }

    /**
     * O padrão do Android costuma ser a voz mais simples. Escolhe a pt-BR de maior qualidade instalada
     * (as vozes "de rede" do Google são neurais e soam bem mais humanas; sem internet, o motor usa a local).
     */
    private fun escolherMelhorVoz() {
        val motor = tts ?: return
        val vozes = try {
            motor.voices
        } catch (_: Exception) {
            null
        } ?: return
        val melhor = vozes
            .filter { it.locale.language == "pt" && (it.locale.country.isEmpty() || it.locale.country == "BR") }
            .maxByOrNull {
                EscolhaDeVoz.pontos(
                    qualidade = it.quality,
                    precisaDeRede = it.isNetworkConnectionRequired,
                    naoInstalada = TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED in it.features,
                    doBrasil = it.locale.country == "BR",
                )
            } ?: return
        try {
            motor.voice = melhor
        } catch (_: Exception) {
        }
    }

    /** Toca o MP3; se falhar, usa a voz do relógio com o mesmo texto. */
    fun tocarMp3(arquivo: File, textoReserva: String) {
        parar()
        val id = ++falaAtual
        pedirFoco()
        try {
            player = MediaPlayer().apply {
                setAudioAttributes(atributos)
                setDataSource(arquivo.path)
                setOnCompletionListener { terminou("$id") }
                setOnErrorListener { _, _, _ ->
                    liberarPlayer()
                    if (id == falaAtual) falarLocal(textoReserva)
                    true
                }
                prepare()
                start()
            }
        } catch (_: Exception) {
            liberarPlayer()
            falarLocal(textoReserva)
        }
    }

    /** Voz do relógio. */
    fun falarLocal(texto: String) {
        parar()
        val id = ++falaAtual
        if (!ttsPronto && !ttsFalhou && tts != null) {
            pendente = id to texto
            return
        }
        falarAgora(id, texto)
    }

    private fun falarAgora(id: Int, texto: String) {
        val motor = tts
        if (!ttsPronto || motor == null) {
            principal.post { terminou("$id") }
            return
        }
        pedirFoco()
        val resultado = motor.speak(texto, TextToSpeech.QUEUE_FLUSH, Bundle(), "$id")
        if (resultado != TextToSpeech.SUCCESS) principal.post { terminou("$id") }
    }

    /** Interrompe sem avisar aoTerminar. */
    fun parar() {
        falaAtual++
        pendente = null
        liberarPlayer()
        tts?.stop()
        audio.abandonAudioFocusRequest(foco)
    }

    fun encerrar() {
        parar()
        tts?.shutdown()
        tts = null
    }

    private fun terminou(id: String?) {
        if (id != "$falaAtual") return // fala antiga, já interrompida
        liberarPlayer()
        audio.abandonAudioFocusRequest(foco)
        aoTerminar()
    }

    private fun pedirFoco() {
        audio.requestAudioFocus(foco)
    }

    private fun liberarPlayer() {
        player?.let {
            it.setOnCompletionListener(null)
            it.setOnErrorListener(null)
            try {
                it.stop()
            } catch (_: Exception) {
            }
            it.release()
        }
        player = null
    }
}
