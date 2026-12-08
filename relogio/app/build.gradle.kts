plugins {
    id("com.android.application")
}

// Número da versão: o GitHub Actions passa o número da execução (-PversionCode=N),
// assim cada APK novo instala por cima do anterior.
val numeroVersao = providers.gradleProperty("versionCode").map { it.toInt() }.getOrElse(1)

// Endereço do porteiro já preenchido no app (opcional, não é segredo): -PlyraEndereco=https://...
// Só letras, números e . : / - entram, para não quebrar o código gerado.
val enderecoPadrao = providers.gradleProperty("lyraEndereco").getOrElse("")
    .filter { it.isLetterOrDigit() || it in ".:/-" }

// Assinatura fixa vem de variáveis de ambiente (segredos do GitHub Actions).
// Sem elas, o APK sai com a assinatura de depuração.
val chaveiro = providers.environmentVariable("LYRA_KEYSTORE").orNull
val senhaChaveiro = providers.environmentVariable("LYRA_KEYSTORE_SENHA").orNull

android {
    namespace = "ia.pessoal.lyra"
    compileSdk = 37

    defaultConfig {
        applicationId = "ia.pessoal.lyra"
        // 26 = Android 8.0: muitos relógios dizem Android 9 mas rodam uma versão anterior.
        minSdk = 26
        targetSdk = 37
        versionCode = numeroVersao
        versionName = "0.1.$numeroVersao"
        buildConfigField("String", "ENDERECO_PADRAO", "\"$enderecoPadrao\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (chaveiro != null && senhaChaveiro != null) {
            create("lyra") {
                storeFile = file(chaveiro)
                storePassword = senhaChaveiro
                keyAlias = "lyra"
                keyPassword = senhaChaveiro
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("lyra") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // org.json de verdade nos testes (o android.jar só tem a casca).
    testImplementation("org.json:json:20260814")
}
