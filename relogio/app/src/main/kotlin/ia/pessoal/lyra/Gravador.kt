package ia.pessoal.lyra

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import java.io.ByteArrayOutputStream
import kotlin.math.max

/**
 * Grava a voz em PCM 16 kHz mono numa thread própria e entrega um WAV pronto.
 * Para sozinho quando a pessoa termina de falar (DetectorDeFala) ou no toque.
 */
class Gravador(
    private val aoNivel: (Double) -> Unit,
    private val aoTerminar: (Resultado) -> Unit,
) {
    sealed class Resultado {
        class Audio(val wav: ByteArray, val falou: Boolean, val duracaoMs: Int) : Resultado()
        object Cancelado : Resultado()
        object Falhou : Resultado()
    }

    private val principal = Handler(Looper.getMainLooper())

    @Volatile private var parar = false
    @Volatile private var cancelar = false
    private var thread: Thread? = null

    val gravando: Boolean get() = thread?.isAlive == true

    /** Chamar só depois de ter a permissão RECORD_AUDIO. */
    @SuppressLint("MissingPermission")
    fun iniciar() {
        if (gravando) return
        parar = false
        cancelar = false
        thread = Thread({ gravar() }, "lyra-gravador").apply { start() }
    }

    /** Para e envia o que já foi gravado. */
    fun terminar() {
        parar = true
    }

    /** Para e joga fora. */
    fun cancelar() {
        cancelar = true
        parar = true
    }

    @SuppressLint("MissingPermission")
    private fun gravar() {
        val quadro = TAXA / 10 * 2 // 100 ms em bytes
        val minimo = AudioRecord.getMinBufferSize(TAXA, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val gravador = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                TAXA,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                max(minimo, quadro * 4),
            )
        } catch (_: Exception) {
            entregar(Resultado.Falhou)
            return
        }
        if (gravador.state != AudioRecord.STATE_INITIALIZED) {
            gravador.release()
            entregar(Resultado.Falhou)
            return
        }

        val detector = DetectorDeFala()
        val saida = ByteArrayOutputStream(TAXA * 2 * 8)
        val buffer = ByteArray(quadro)
        var falhou = false
        try {
            gravador.startRecording()
            if (gravador.recordingState != AudioRecord.RECORDSTATE_RECORDING) falhou = true
            while (!parar && !falhou) {
                var lidos = 0
                while (lidos < quadro && !parar) {
                    val n = gravador.read(buffer, lidos, quadro - lidos)
                    if (n < 0) {
                        falhou = true
                        break
                    }
                    if (n == 0) Thread.sleep(5) // não gira em falso se o microfone atrasar
                    lidos += n
                }
                saida.write(buffer, 0, lidos)
                if (lidos == quadro) {
                    val nivel = Wav.rms(buffer, lidos)
                    principal.post { aoNivel(nivel) }
                    if (detector.deveParar(nivel)) break
                }
            }
        } catch (_: Exception) {
            falhou = true
        } finally {
            try {
                gravador.stop()
            } catch (_: Exception) {
            }
            gravador.release()
        }

        val pcm = saida.toByteArray()
        entregar(
            when {
                cancelar -> Resultado.Cancelado
                falhou && pcm.isEmpty() -> Resultado.Falhou
                else -> Resultado.Audio(Wav.montar(pcm, TAXA), detector.falou, pcm.size * 1000 / (TAXA * 2))
            },
        )
    }

    private fun entregar(resultado: Resultado) {
        principal.post { aoTerminar(resultado) }
    }

    companion object {
        const val TAXA = 16_000
    }
}
