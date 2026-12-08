package ia.pessoal.lyra

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.WindowManager
import android.widget.ImageButton
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.min

class MainActivity : Activity() {

    private enum class Estado { PARADO, OUVINDO, PENSANDO, FALANDO }

    private lateinit var config: Config
    private lateinit var voz: Voz
    private lateinit var gravador: Gravador
    private lateinit var rede: ExecutorService
    private lateinit var acoes: Acoes

    private lateinit var estadoTexto: TextView
    private lateinit var botao: ImageButton
    private lateinit var ouviTexto: TextView
    private lateinit var respostaTexto: TextView
    private lateinit var rolagem: ScrollView

    private var estado = Estado.PARADO
    /** Muda a cada pedido; resposta de pedido velho é ignorada. */
    @Volatile private var rodada = 0
    /** Ligação ou SMS que abre depois que a Lyra termina de falar. */
    private var pendentes: List<Acao> = emptyList()
    private var ouvirQuandoPronto = false
    private var configJaAberta = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        config = Config(this)
        rede = Executors.newSingleThreadExecutor()
        acoes = Acoes(this)
        voz = Voz(this) {
            if (estado == Estado.FALANDO) mudar(Estado.PARADO)
            abrirPendentes()
        }
        gravador = Gravador(aoNivel = ::mostrarNivel, aoTerminar = ::aoGravar)

        estadoTexto = findViewById(R.id.estado)
        botao = findViewById(R.id.botao)
        ouviTexto = findViewById(R.id.ouvi)
        respostaTexto = findViewById(R.id.resposta)
        rolagem = findViewById(R.id.rolagem)

        botao.setOnClickListener { aoTocar() }
        respostaTexto.setOnClickListener { if (estado == Estado.FALANDO) pararDeFalar() }
        findViewById<ImageButton>(R.id.configurar).setOnClickListener { abrirConfig() }

        ouvirQuandoPronto = savedInstanceState == null && (config.ouvirAoAbrir || pedidoDeAssistente(intent))
        mudar(Estado.PARADO)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (pedidoDeAssistente(intent) || config.ouvirAoAbrir) ouvirQuandoPronto = true
    }

    override fun onResume() {
        super.onResume()
        if (!config.pronta) {
            ouvirQuandoPronto = false
            // Abre a configuração uma vez; se a pessoa voltar sem salvar, não insiste.
            if (!configJaAberta) {
                configJaAberta = true
                abrirConfig()
            } else {
                mostrarEstado(getString(R.string.falta_configurar))
            }
            return
        }
        verificarVozDaNuvem()
        if (ouvirQuandoPronto && estado == Estado.PARADO) {
            ouvirQuandoPronto = false
            comecarAOuvir()
        }
    }

    override fun onPause() {
        super.onPause()
        // Microfone nunca fica ligado com a Lyra fora da tela.
        if (estado == Estado.OUVINDO) {
            gravador.cancelar()
            mudar(Estado.PARADO)
        }
    }

    override fun onDestroy() {
        gravador.cancelar()
        voz.encerrar()
        rede.shutdownNow()
        super.onDestroy()
    }

    private fun abrirConfig() = startActivity(Intent(this, ConfigActivity::class.java))

    private fun pedidoDeAssistente(intent: Intent?) =
        intent?.action == Intent.ACTION_ASSIST || intent?.action == Intent.ACTION_VOICE_COMMAND

    // ---- Toque no botão ----

    private fun aoTocar() {
        when (estado) {
            Estado.PARADO -> if (config.pronta) comecarAOuvir() else abrirConfig()
            Estado.OUVINDO -> gravador.terminar()
            Estado.PENSANDO -> {
                rodada++ // desiste da resposta que está a caminho
                mudar(Estado.PARADO)
            }
            Estado.FALANDO -> pararDeFalar()
        }
    }

    private fun comecarAOuvir() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), PEDIDO_MICROFONE)
            return
        }
        voz.parar()
        pendentes = emptyList()
        vibrar()
        mudar(Estado.OUVINDO)
        gravador.iniciar()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == PEDIDO_CONTATOS) {
            // Com ou sem permissão, segue: sem ela, o SMS abre sem destinatário e a ligação avisa.
            val lista = pendentes
            pendentes = emptyList()
            lista.firstNotNullOfOrNull { acoes.executar(it) }?.let(::mostrarEstado)
            return
        }
        if (requestCode != PEDIDO_MICROFONE) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            comecarAOuvir()
        } else {
            mostrarEstado(getString(R.string.sem_microfone))
        }
    }

    private fun pararDeFalar() {
        voz.parar()
        mudar(Estado.PARADO)
        abrirPendentes()
    }

    /** Abre a ligação ou o SMS pedidos; se precisar, pede antes para ler os contatos. */
    private fun abrirPendentes() {
        if (pendentes.isEmpty()) return
        if (acoes.precisaDosContatos(pendentes)) {
            requestPermissions(arrayOf(Manifest.permission.READ_CONTACTS), PEDIDO_CONTATOS)
            return
        }
        val lista = pendentes
        pendentes = emptyList()
        lista.firstNotNullOfOrNull { acoes.executar(it) }?.let(::mostrarEstado)
    }

    // ---- Depois de gravar ----

    private fun aoGravar(resultado: Gravador.Resultado) {
        if (estado != Estado.OUVINDO) return
        vibrar()
        when (resultado) {
            is Gravador.Resultado.Cancelado -> mudar(Estado.PARADO)
            is Gravador.Resultado.Falhou -> {
                mudar(Estado.PARADO)
                mostrarEstado(getString(R.string.microfone_ocupado))
            }
            is Gravador.Resultado.Audio -> {
                if (resultado.duracaoMs < 400) {
                    mudar(Estado.PARADO)
                    mostrarEstado(getString(R.string.curto_demais))
                } else {
                    enviar(resultado.wav)
                }
            }
        }
    }

    private fun enviar(wav: ByteArray) {
        mudar(Estado.PENSANDO)
        val minhaRodada = ++rodada
        val porteiro = Porteiro(Config.normalizarEndereco(config.endereco) ?: "", config.chave)
        val historico = Lyra.historico.lista()
        val usarVozDaNuvem = Lyra.vozDaNuvem
        val arquivoVoz = File(cacheDir, "fala.mp3")

        rede.execute {
            try {
                val corpo = Protocolo.corpoConversaAudio(wav, Protocolo.horaLocal(), historico)
                val r = porteiro.conversa(corpo)
                if (r.ouvi.isEmpty()) {
                    naTela(minhaRodada) {
                        mudar(Estado.PARADO)
                        mostrarEstado(getString(R.string.nao_ouvi))
                    }
                    return@execute
                }
                if (minhaRodada != rodada) return@execute

                // Alarme e timer já: se o relógio não conseguir, a Lyra fala isso em vez de dizer que fez.
                val falhas = r.acoes.filterNot { it.abreOutraTela }.mapNotNull { acoes.executar(it) }
                val fala = if (falhas.isEmpty()) r.resposta else falhas.joinToString(" ")
                val depois = r.acoes.filter { it.abreOutraTela }

                Lyra.historico.adicionar(Fala.USUARIO, r.ouvi)
                Lyra.historico.adicionar(Fala.LYRA, fala)
                naTela(minhaRodada) { mostrarConversa(r.ouvi, fala) }

                var temMp3 = false
                if (usarVozDaNuvem) {
                    try {
                        arquivoVoz.writeBytes(porteiro.voz(fala))
                        temMp3 = true
                    } catch (e: ErroPorteiro) {
                        if (e.status == 503) Lyra.vozDaNuvem = false
                    } catch (_: IOException) {
                    }
                }
                naTela(minhaRodada) {
                    pendentes = depois
                    mudar(Estado.FALANDO)
                    if (temMp3) voz.tocarMp3(arquivoVoz, fala) else voz.falarLocal(fala)
                }
            } catch (e: ErroPorteiro) {
                naTela(minhaRodada) {
                    mudar(Estado.PARADO)
                    mostrarEstado(e.message ?: "")
                }
            } catch (e: Exception) {
                naTela(minhaRodada) {
                    mudar(Estado.PARADO)
                    mostrarEstado(getString(R.string.sem_conexao))
                }
            }
        }
    }

    /** Pergunta ao porteiro, uma vez por abertura, se a voz da nuvem está ligada. */
    private fun verificarVozDaNuvem() {
        if (Lyra.vozVerificada) return
        Lyra.vozVerificada = true
        val porteiro = Porteiro(Config.normalizarEndereco(config.endereco) ?: return, config.chave)
        rede.execute {
            try {
                Lyra.vozDaNuvem = porteiro.saude().optString("voz") != "voz do relógio"
            } catch (_: Exception) {
                Lyra.vozVerificada = false // tenta de novo na próxima vez
            }
        }
    }

    private fun naTela(minhaRodada: Int, acao: () -> Unit) {
        runOnUiThread {
            if (minhaRodada == rodada && !isDestroyed) acao()
        }
    }

    // ---- Tela ----

    private fun mudar(novo: Estado) {
        estado = novo
        val (cor, texto) = when (novo) {
            Estado.PARADO -> R.color.parado to R.string.toque_para_falar
            Estado.OUVINDO -> R.color.ouvindo to R.string.ouvindo
            Estado.PENSANDO -> R.color.pensando to R.string.pensando
            Estado.FALANDO -> R.color.falando to R.string.falando
        }
        botao.backgroundTintList = ColorStateList.valueOf(getColor(cor))
        estadoTexto.setText(texto)
        botao.scaleX = 1f
        botao.scaleY = 1f
        // Tela acesa enquanto ouve, pensa ou fala.
        if (novo == Estado.PARADO) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun mostrarEstado(texto: String) {
        estadoTexto.text = texto
    }

    private fun mostrarConversa(ouvi: String, resposta: String) {
        ouviTexto.text = getString(R.string.voce_disse, ouvi)
        respostaTexto.text = resposta
        rolagem.scrollTo(0, 0)
    }

    private fun mostrarNivel(nivel: Double) {
        if (estado != Estado.OUVINDO) return
        val escala = 1f + min(nivel / 4000.0, 0.15).toFloat()
        botao.scaleX = escala
        botao.scaleY = escala
    }

    private fun vibrar() {
        val vibrador = getSystemService(Vibrator::class.java) ?: return
        if (vibrador.hasVibrator()) vibrador.vibrate(VibrationEffect.createOneShot(35, VibrationEffect.DEFAULT_AMPLITUDE))
    }

    companion object {
        private const val PEDIDO_MICROFONE = 1
        private const val PEDIDO_CONTATOS = 2
    }
}

/** Estado que sobrevive enquanto o app está na memória. */
object Lyra {
    val historico = Historico()
    @Volatile var vozDaNuvem = true
    @Volatile var vozVerificada = false
}
