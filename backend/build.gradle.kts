plugins {
    kotlin("jvm") version "2.4.21"
    kotlin("plugin.spring") version "2.4.21"
    id("org.springframework.boot") version "4.2.1"
}

group = "roundstride"
version = "1.0.0"
repositories { mavenCentral() }
kotlin {
    jvmToolchain(21)
}

dependencies {
    implementation(platform(org.springframework.boot.gradle.plugin.SpringBootPlugin.BOM_COORDINATES))
    listOf("webmvc", "validation", "jdbc", "flyway", "mail", "actuator", "session-jdbc",
        "security-oauth2-authorization-server", "security-oauth2-client").forEach {
        implementation("org.springframework.boot:spring-boot-starter-$it")
    }
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    implementation("tools.jackson.module:jackson-module-kotlin")
    implementation("org.flywaydb:flyway-database-postgresql")
    runtimeOnly("org.postgresql:postgresql")
    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.security:spring-security-test")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.processResources {
    from("../content") {
        include("problems.json", "development-cases.json")
        into("content")
    }
    from("../web/dist") { into("static") }
}
tasks.test {
    useJUnitPlatform()
    // Staging submissions must always exercise the current remote service.
    if (System.getenv("RUN_JUDGE_MATRIX") == "true" || System.getenv("RUN_LOCAL_COMPILERS") == "true") {
        outputs.upToDateWhen { false }
    }
}
tasks.bootJar {
    archiveFileName.set("roundstride.jar")
    doFirst { check(file("../web/dist/index.html").isFile) { "Build web/ before packaging" } }
}

val formatter by configurations.creating
dependencies { formatter("com.facebook:ktfmt:0.64") }
for (name in listOf("formatKotlin", "checkKotlinStyle")) {
    tasks.register<JavaExec>(name) {
        classpath = formatter
        mainClass.set("com.facebook.ktfmt.cli.Main")
        args("--kotlinlang-style")
        if (name == "checkKotlinStyle") args("--dry-run", "--set-exit-if-changed")
        args("src")
    }
}
tasks.check { dependsOn("checkKotlinStyle") }
