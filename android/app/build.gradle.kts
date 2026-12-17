plugins {
    id("com.android.application")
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
