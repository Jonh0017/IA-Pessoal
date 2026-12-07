package ia.pessoal.lyra

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.util.Base64

class WavTest {
    @Test
    fun cabecalhoDescreveOAudio() {
        val pcm = ByteArray(3200) { it.toByte() }
        val wav = Wav.montar(pcm, 16_000)
        assertEquals(44 + pcm.size, wav.size)
        assertEquals("RIFF", String(wav, 0, 4, Charsets.US_ASCII))
        assertEquals("WAVE", String(wav, 8, 4, Charsets.US_ASCII))
        assertEquals("data", String(wav, 36, 4, Charsets.US_ASCII))
        val b = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        assertEquals(36 + pcm.size, b.getInt(4))
        assertEquals(1, b.getShort(22).toInt()) // mono
        assertEquals(16_000, b.getInt(24))
        assertEquals(32_000, b.getInt(28))
        assertEquals(16, b.getShort(34).toInt())
        assertEquals(pcm.size, b.getInt(40))
        assertArrayEquals(pcm, wav.copyOfRange(44, wav.size))
    }

    @Test
    fun rmsDeOndaConhecida() {
        assertEquals(0.0, Wav.rms(ByteArray(320)), 0.0)
        val b = ByteBuffer.allocate(320).order(ByteOrder.LITTLE_ENDIAN)
        repeat(160) { b.putShort(if (it % 2 == 0) 1000 else -1000) }
        assertEquals(1000.0, Wav.rms(b.array()), 0.01)
    }
}

class DetectorDeFalaTest {
    private fun quadrosAteParar(detector: DetectorDeFala, niveis: Sequence<Double>): Int {
        var n = 0
        for (nivel in niveis) {
            n++
            if (detector.deveParar(nivel)) return n
        }
        return -1
    }

    @Test
    fun paraAos7SegundosSeNinguemFalou() {
        val d = DetectorDeFala()
        assertEquals(70, quadrosAteParar(d, generateSequence { 80.0 }))
        assertFalse(d.falou)
    }

    @Test
    fun paraUmSegundoEMeioDepoisDaFala() {
        val d = DetectorDeFala()
        // 0,5 s de silêncio, 2 s de fala, depois silêncio.
        val niveis = List(5) { 80.0 } + List(20) { 3000.0 } + List(100) { 90.0 }
        assertEquals(5 + 20 + 15, quadrosAteParar(d, niveis.asSequence()))
        assertTrue(d.falou)
    }

    @Test
    fun ruidoDoComecoNaoAtrapalha() {
        val d = DetectorDeFala()
        // Microfone ligando (zeros), depois ruído ambiente de 500 e fala de 4000.
        val niveis = listOf(0.0, 0.0) + List(5) { 500.0 } + List(10) { 4000.0 } + List(100) { 500.0 }
        assertEquals(2 + 5 + 10 + 15, quadrosAteParar(d, niveis.asSequence()))
    }

    @Test
    fun respeitaOLimiteDe25Segundos() {
        val d = DetectorDeFala()
        assertEquals(250, quadrosAteParar(d, List(5) { 80.0 }.asSequence() + generateSequence { 5000.0 }))
    }
}

class ProtocoloTest {
    @Test
    fun corpoDaConversaPorAudio() {
        val wav = byteArrayOf(1, 2, 3, 4)
        val historico = listOf(Fala(Fala.USUARIO, "oi"), Fala(Fala.LYRA, "Olá, Chefe."))
        val dados = JSONObject(Protocolo.corpoConversaAudio(wav, "2026-12-07T18:25:00-03:00", historico))
        assertArrayEquals(wav, Base64.getDecoder().decode(dados.getString("audio_base64")))
        assertEquals("2026-12-07T18:25:00-03:00", dados.getString("hora_local"))
        val h = dados.getJSONArray("historico")
        assertEquals(2, h.length())
        assertEquals("usuario", h.getJSONObject(0).getString("papel"))
        assertEquals("Olá, Chefe.", h.getJSONObject(1).getString("texto"))
    }

    @Test
    fun horaLocalNoFormatoQueOPorteiroEntende() {
        val agora = ZonedDateTime.of(2026, 12, 7, 18, 25, 0, 123_456_789, ZoneOffset.ofHours(-3))
        val hora = Protocolo.horaLocal(agora)
        assertEquals("2026-12-07T18:25:00-03:00", hora)
        assertTrue(Regex("""^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}""").containsMatchIn(hora))
    }

    @Test
    fun leARespostaDaConversa() {
        val r = Protocolo.lerConversa("""{"ouvi":" que horas são? ","resposta":"Seis e vinte e cinco, Chefe.","ms":{"total":900}}""")
        assertEquals("que horas são?", r.ouvi)
        assertEquals("Seis e vinte e cinco, Chefe.", r.resposta)
        assertEquals("", Protocolo.lerConversa("""{"ouvi":"","resposta":""}""").ouvi)
    }

    @Test
    fun mensagensDeErroEmPortugues() {
        assertEquals("Chave recusada. Confira nas configurações.", Protocolo.mensagemDeErro(401, """{"erro":"chave errada"}"""))
        assertEquals(
            "Defina o segredo LYRA_CHAVE no painel da Cloudflare.",
            Protocolo.mensagemDeErro(503, """{"erro":"defina o segredo LYRA_CHAVE no painel da Cloudflare"}"""),
        )
        assertEquals("A Lyra tropeçou do outro lado. Tente de novo.", Protocolo.mensagemDeErro(502, "<html>"))
        assertEquals("Erro 418 do porteiro.", Protocolo.mensagemDeErro(418, ""))
    }
}

class HistoricoTest {
    @Test
    fun guardaSoAsUltimasOitoFalas() {
        val h = Historico()
        repeat(12) { h.adicionar(Fala.USUARIO, "fala $it") }
        val lista = h.lista()
        assertEquals(8, lista.size)
        assertEquals("fala 4", lista.first().texto)
        assertEquals("fala 11", lista.last().texto)
    }

    @Test
    fun cortaTextoLongoEIgnoraVazio() {
        val h = Historico()
        h.adicionar(Fala.LYRA, "   ")
        h.adicionar(Fala.LYRA, "a".repeat(800))
        assertEquals(1, h.lista().size)
        assertEquals(500, h.lista()[0].texto.length)
    }

    @Test
    fun esqueceDepoisDe15Minutos() {
        var agora = 0L
        val h = Historico(relogio = { agora })
        h.adicionar(Fala.USUARIO, "oi")
        agora += 14 * 60_000L
        assertEquals(1, h.lista().size)
        agora += 2 * 60_000L
        assertTrue(h.lista().isEmpty())
    }
}

class EnderecoTest {
    @Test
    fun aceitaEnderecoComOuSemHttps() {
        assertEquals("https://lyra.nome.workers.dev", Config.normalizarEndereco("lyra.nome.workers.dev"))
        assertEquals("https://lyra.nome.workers.dev", Config.normalizarEndereco(" https://lyra.nome.workers.dev/ "))
        assertEquals("https://lyra.nome.workers.dev", Config.normalizarEndereco("HTTPS://lyra.nome.workers.dev"))
    }

    @Test
    fun recusaEnderecoInseguroOuEstranho() {
        assertNull(Config.normalizarEndereco(""))
        assertNull(Config.normalizarEndereco("http://lyra.nome.workers.dev"))
        assertNull(Config.normalizarEndereco("localhost"))
        assertNull(Config.normalizarEndereco("https://lyra.nome.workers.dev/?x=1"))
        assertNull(Config.normalizarEndereco("https://eu:senha@lyra.nome.workers.dev"))
        assertNull(Config.normalizarEndereco("https://lyra nome.dev"))
    }
}
