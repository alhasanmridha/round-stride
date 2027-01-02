package roundstride

import java.net.http.HttpClient
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.context.annotation.Bean
import org.springframework.core.env.Environment
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.stereotype.Component
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException

@SpringBootApplication
@EnableScheduling
class Application {
    @Bean fun clock(): Clock = Clock.systemUTC()

    @Bean
    fun http(): HttpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(6)).build()
}

fun main(args: Array<String>) {
    runApplication<Application>(*args)
}

typealias Json = Map<String, Any?>

class ProblemResponse(val status: Int, override val message: String) : RuntimeException(message)

fun invalid(): Nothing =
    throw ProblemResponse(422, "Check your duration, language, revision and input.")

fun missing(): Nothing = throw ProblemResponse(404, "This record is unavailable.")

fun stale(): Nothing =
    throw ProblemResponse(409, "This interview changed. Resume it to restore your draft.")

fun unavailable(): Nothing =
    throw ProblemResponse(503, "Voice unavailable. Check your connection and retry.")

fun denied(): Nothing = throw ProblemResponse(401, "Please sign in to an approved account.")

fun String.bytes() = toByteArray().size

fun Instant.utcDate() = atZone(ZoneOffset.UTC).toLocalDate()

fun String.uuid(): UUID =
    try {
        UUID.fromString(this)
    } catch (_: IllegalArgumentException) {
        invalid()
    }

@RestControllerAdvice
class ApiErrors {
    @ExceptionHandler(ProblemResponse::class)
    fun failure(e: ProblemResponse) =
        ResponseEntity.status(e.status).body(mapOf("error" to e.message))

    @ExceptionHandler(
        HttpMessageNotReadableException::class,
        MethodArgumentTypeMismatchException::class,
    )
    fun badRequest() = failure(ProblemResponse(422, "Check the submitted fields."))
}

@Component
class Settings(private val env: Environment) {
    fun option(name: String, default: String = ""): String =
        env.getProperty(name)?.takeIf { it.isNotBlank() } ?: default

    fun required(name: String) = option(name).also { require(it.isNotBlank()) { "Missing $name" } }

    val mode = option("PREP_MODE", "local")
    val hosted = mode == "hosted"
    val accounts = mode != "local"
    val live = hosted || option("LIVE_VOICE") == "true"
    val origin = option("PUBLIC_ORIGIN", "http://127.0.0.1:" + option("PORT", "8080")).trimEnd('/')
    val maxInterviews = option("MAX_INTERVIEWS", "3").toInt()
    val monthly = option("OPENAI_MONTHLY_USD", "50").toBigDecimal()
    val voiceKey = if (live) required("OPENAI_API_KEY") else ""
    val realtime = option("REALTIME_MODEL", "gpt-realtime-2.1-mini")
    val transcription = option("TRANSCRIPTION_MODEL", "gpt-transcribe")
    val report = option("REPORT_MODEL", "gpt-6-luna")
    val openAI =
        if (hosted) "https://api.openai.com/v1"
        else option("OPENAI_BASE", "https://api.openai.com/v1")
    val from = option("MAIL_FROM", "practice@localhost")

    init {
        require(mode in setOf("local", "accounts", "hosted"))
        require(maxInterviews > 0 && monthly.signum() >= 0)
        if (hosted) {
            listOf(
                    "PUBLIC_ORIGIN",
                    "JDBC_URL",
                    "DB_USER",
                    "DB_PASSWORD",
                    "SMTP_HOST",
                    "SMTP_USER",
                    "SMTP_PASSWORD",
                    "MAIL_FROM",
                    "GOOGLE_CLIENT_ID",
                    "GOOGLE_CLIENT_SECRET",
                    "SIGNING_KEY",
                    "CLIENT_SECRET",
                    "GRADING_CASES",
                    "JUDGE0_URL",
                    "JUDGE0_TOKEN",
                    "JUDGE0_DELETE_TOKEN",
                )
                .forEach(::required)
            require(origin.matches(Regex("https://[a-zA-Z0-9.-]+(:[0-9]+)?")))
            require(option("SMTP_TLS") == "true" && option("SECURE_COOKIES") == "true")
            require(required("CLIENT_SECRET").length >= 32)
        }
    }
}
