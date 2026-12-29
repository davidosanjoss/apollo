plugins {
    // O plugin do Android 9 já compila Kotlin (sem aplicar org.jetbrains.kotlin.android);
    // a linha abaixo só escolhe a versão do Kotlin: o GeckoView pede a 2.4.
    id("com.android.application") version "9.5.3" apply false
    id("org.jetbrains.kotlin.android") version "2.4.21" apply false
}
