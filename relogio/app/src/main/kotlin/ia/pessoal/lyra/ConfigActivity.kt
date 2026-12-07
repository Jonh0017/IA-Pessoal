package ia.pessoal.lyra

import android.app.Activity
import android.os.Bundle
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import java.util.concurrent.Executors

/** Tela de primeira vez: endereço do porteiro e a chave. Testa antes de liberar. */
class ConfigActivity : Activity() {

    private val rede = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_config)
        val config = Config(this)

        val endereco = findViewById<EditText>(R.id.endereco)
        val chave = findViewById<EditText>(R.id.chave)
        val ouvirAoAbrir = findViewById<CheckBox>(R.id.ouvirAoAbrir)
        val salvar = findViewById<Button>(R.id.salvar)
        val resultado = findViewById<TextView>(R.id.resultado)
        findViewById<TextView>(R.id.versao).text = getString(R.string.versao, BuildConfig.VERSION_NAME)

        endereco.setText(config.endereco.removePrefix("https://"))
        chave.setText(config.chave)
        ouvirAoAbrir.isChecked = config.ouvirAoAbrir

        salvar.setOnClickListener {
            val enderecoOk = Config.normalizarEndereco(endereco.text.toString())
            val chaveOk = chave.text.toString().trim()
            when {
                enderecoOk == null -> resultado.setText(R.string.config_endereco_invalido)
                chaveOk.isEmpty() -> resultado.setText(R.string.config_chave_vazia)
                else -> {
                    config.endereco = enderecoOk
                    config.chave = chaveOk
                    config.ouvirAoAbrir = ouvirAoAbrir.isChecked
                    Lyra.vozVerificada = false
                    Lyra.historico.limpar()
                    testar(enderecoOk, chaveOk, salvar, resultado)
                }
            }
        }
    }

    private fun testar(endereco: String, chave: String, salvar: Button, resultado: TextView) {
        salvar.isEnabled = false
        resultado.setText(R.string.config_testando)
        rede.execute {
            val falha: String? = try {
                Porteiro(endereco, chave).confere()
                null
            } catch (e: ErroPorteiro) {
                e.message
            } catch (_: Exception) {
                getString(R.string.sem_conexao)
            }
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                salvar.isEnabled = true
                if (falha == null) {
                    Toast.makeText(this, R.string.config_ok, Toast.LENGTH_SHORT).show()
                    finish()
                } else {
                    resultado.text = falha
                }
            }
        }
    }

    override fun onDestroy() {
        rede.shutdownNow()
        super.onDestroy()
    }
}
