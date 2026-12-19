import java.util.Properties

plugins {
    id("com.android.application")
}

// Release signing: android/keystore.properties (storeFile, storePassword, keyAlias, keyPassword), kept out of git
// like the keystore itself. Without the file a release build comes out unsigned.
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.rfcpay.smsbridge"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.rfcpay.smsbridge"
        minSdk = 26
        // 37 blocks http://192.168.x.x (local network permission), which testing against a PC needs.
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    signingConfigs {
        if (keystoreProps.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    implementation("androidx.work:work-runtime:2.10.1")
    testImplementation("junit:junit:4.13.2")
}
