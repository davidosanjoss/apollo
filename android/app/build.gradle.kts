plugins {
    id("com.android.application")
}

// A versão do app é a do computador (package.json): o lançamento gera os dois da mesma tag.
// versionCode = MAJOR*10000 + MINOR*100 + PATCH (1.4.0 → 10400), sempre crescente.
val appVersion = (groovy.json.JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>)["version"] as String
val appVersionCode = appVersion.split('.').map { it.takeWhile(Char::isDigit).toInt() }.let { (a, b, c) -> a * 10000 + b * 100 + c }

android {
    namespace = "io.github.davidosanjoss.apollo"
    // O GeckoView 162 pede a API 37.2.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "io.github.davidosanjoss.apollo"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersion
    }

    // Chave do app (só no lançamento, pelos secrets do GitHub; ver docs/RELEASING.md). Sem ela, o
    // APK de lançamento sai sem assinatura e o de depuração usa a chave de depuração da máquina.
    val keystore = System.getenv("APOLLO_KEYSTORE")?.takeIf { it.isNotEmpty() }
    signingConfigs {
        if (keystore != null) create("apollo") {
            storeFile = file(keystore)
            storePassword = System.getenv("APOLLO_KEYSTORE_PASSWORD")
            keyAlias = "apollo"
            keyPassword = System.getenv("APOLLO_KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystore != null) signingConfig = signingConfigs.getByName("apollo")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // Um APK por arquitetura: o GeckoView inteiro tem ~250 MB com as quatro juntas.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "x86_64")
            isUniversalApk = false
        }
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = false
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("org.mozilla.geckoview:geckoview:162.0.20261218144139")
    // FileProvider (downloads no Android 8 e 9); a mesma versão que o GeckoView já traz.
    implementation("androidx.core:core:1.19.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}
