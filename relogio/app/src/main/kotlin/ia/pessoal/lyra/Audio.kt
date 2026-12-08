package ia.pessoal.lyra

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Embrulha PCM 16 bits mono num arquivo WAV, que o Whisper entende sem conversão. */
object Wav {
    fun montar(pcm: ByteArray, taxa: Int): ByteArray {
        val cabecalho = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
            put("RIFF".toByteArray(Charsets.US_ASCII))
            putInt(36 + pcm.size)
            put("WAVE".toByteArray(Charsets.US_ASCII))
            put("fmt ".toByteArray(Charsets.US_ASCII))
            putInt(16)              // tamanho do bloco fmt
            putShort(1)             // PCM
            putShort(1)             // mono
            putInt(taxa)
            putInt(taxa * 2)        // bytes por segundo
            putShort(2)             // bytes por amostra
            putShort(16)            // bits por amostra
            put("data".toByteArray(Charsets.US_ASCII))
            putInt(pcm.size)
        }
        return cabecalho.array() + pcm
    }

    /** Volume (RMS) de um trecho PCM 16 bits little-endian. */
    fun rms(pcm: ByteArray, tamanho: Int = pcm.size): Double {
        val amostras = tamanho / 2
        if (amostras == 0) return 0.0
        var soma = 0.0
        for (i in 0 until amostras) {
            val v = ((pcm[2 * i + 1].toInt() shl 8) or (pcm[2 * i].toInt() and 0xFF)).toShort().toDouble()
            soma += v * v
        }
        return sqrt(soma / amostras)
    }
}

/**
 * Decide quando parar de gravar, quadro a quadro (100 ms cada).
 * Para depois de 1,5 s de silêncio que segue a fala, aos 7 s se ninguém falou,
 * ou no limite de 25 s. O toque no botão sempre para antes.
 */
class DetectorDeFala(
    private val msPorQuadro: Int = 100,
    private val maxMs: Int = 25_000,
    private val esperaSemFalaMs: Int = 7_000,
    private val silencioFinalMs: Int = 1_500,
) {
    var falou = false
        private set

    private var quadros = 0
    private var piso = Double.MAX_VALUE
    private var acima = 0
    private var silencioMs = 0

    /** Devolve true quando é hora de parar. */
    fun deveParar(rms: Double): Boolean {
        quadros++
        val ms = quadros * msPorQuadro
        // Os dois primeiros quadros costumam vir zerados enquanto o microfone liga.
        if (quadros > 2) {
            piso = min(piso, max(rms, 30.0))
            val limiar = max(piso * 3.0, 300.0)
            if (rms >= limiar) {
                acima++
                silencioMs = 0
                if (acima >= 2) falou = true
            } else {
                acima = 0
                if (falou) silencioMs += msPorQuadro
            }
        }
        return ms >= maxMs ||
            (falou && silencioMs >= silencioFinalMs) ||
            (!falou && ms >= esperaSemFalaMs)
    }
}

/** Nota de uma voz do Android para a Lyra. Maior é melhor. */
object EscolhaDeVoz {
    fun pontos(qualidade: Int, precisaDeRede: Boolean, naoInstalada: Boolean, doBrasil: Boolean): Int {
        if (naoInstalada) return Int.MIN_VALUE
        var p = qualidade // 100 (muito baixa) a 500 (muito alta)
        if (doBrasil) p += 1000 // português de Portugal só se não houver do Brasil
        if (precisaDeRede) p += 50 // no Google, as vozes de rede são as neurais
        return p
    }
}
