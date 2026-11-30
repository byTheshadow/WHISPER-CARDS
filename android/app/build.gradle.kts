import java.util.Properties

plugins {
    id("com.android.application")
}

/* 版本号：android/version.properties，改一处即可 */
val versionProps = Properties().apply {
    val f = rootProject.file("version.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val appVersionCode = (versionProps.getProperty("versionCode") ?: "1").toInt()
val appVersionName = versionProps.getProperty("versionName") ?: "1.0.0"

/* 网页端资产：构建时把 ../app 整个拷进 assets，不在仓库里存第二份 */
val webAssetsDir = layout.buildDirectory.dir("generated/webassets")
val copyWebAssets = tasks.register<Copy>("copyWebAssets") {
    from(rootProject.file("../app"))
    into(webAssetsDir)
    // 本地残留文件不参与
    exclude("**/*.orig", "**/*.rej", "**/.DS_Store", "**/Thumbs.db")
}
tasks.named("preBuild") { dependsOn(copyWebAssets) }

/* 签名：CI 里由 secret 解码出临时 jks，经环境变量传进来；本地没有就退回 debug 签名 */
val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.let { file(it) }
val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
val keystoreAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "whisper"
val hasReleaseKey = keystorePath != null && keystorePath.exists() && !keystorePassword.isNullOrEmpty()

android {
    namespace = "com.bytheshadow.whispercards"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bytheshadow.whispercards"
        minSdk = 24
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName
        resourceConfigurations += listOf("zh", "en")
    }

    if (hasReleaseKey) {
        signingConfigs {
            create("release") {
                storeFile = keystorePath
                storePassword = keystorePassword
                keyAlias = keystoreAlias
                keyPassword = keystorePassword
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            isShrinkResources = false
            if (hasReleaseKey) {
                signingConfig = signingConfigs.getByName("release")
            } else {
                // 没有密钥时用 debug 签名，只用于验证能否构建，不可用于长期安装
                signingConfig = signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets["main"].assets.srcDir(webAssetsDir)

    lint {
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
