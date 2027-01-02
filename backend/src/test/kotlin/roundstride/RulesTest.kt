package roundstride

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.http.HttpClient
import java.time.Instant
import java.util.Base64
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.springframework.mock.env.MockEnvironment
import roundstride.execution.Outcome
import roundstride.execution.Runner
import roundstride.grading.categories
import roundstride.grading.fallback
import roundstride.grading.validated
import roundstride.interviews.monday
import roundstride.problems.Catalog
import roundstride.voice.Turns
import tools.jackson.module.kotlin.jacksonMapperBuilder

fun testHost(url: String): MockEnvironment {
    val env = MockEnvironment()
    for (key in
        listOf(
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
            "JUDGE0_TOKEN",
            "JUDGE0_DELETE_TOKEN",
            "OPENAI_API_KEY",
        )) env.setProperty(key, "x".repeat(36))
    for (language in listOf("CPP", "KOTLIN", "PYTHON", "JAVA")) env.setProperty(
        "JUDGE0_" + language,
        "1",
    )
    env.withProperty("PREP_MODE", "hosted")
        .withProperty("PUBLIC_ORIGIN", "https://example.invalid")
        .withProperty("SMTP_TLS", "true")
        .withProperty("SECURE_COOKIES", "true")
        .withProperty("JUDGE0_URL", url)
    return env
}

class RulesTest {
    private val mapper = jacksonMapperBuilder().build()

    @Test
    fun rollover() {
        assertEquals("2026-12-21", monday(Instant.parse("2026-12-27T23:59:59Z")).toString())
        assertEquals("2026-12-28", monday(Instant.parse("2026-12-28T00:00:00Z")).toString())
    }

    @Test
    fun problemRotation() {
        val pool = Catalog(mapper, Settings(MockEnvironment()))
        for (minutes in listOf(30, 45)) {
            val seen = mutableListOf<String>()
            repeat(20) {
                val p = pool.choose(minutes, seen)
                assertFalse(p.id in seen.take((seen.size % 5).coerceAtLeast(1)))
                assertFalse("hints" in p.publicView())
                assertFalse("followup" in p.publicView())
                seen.add(0, p.id)
            }
            assertTrue(seen.chunked(5).all { it.toSet().size == 5 })
        }
    }

    @Test
    fun output() {
        val result = Outcome("completed", " 1  2\n")
        assertEquals("passed", result.verdict("1 2").status)
        assertEquals("completed", result.verdict(null).status)
        assertEquals("wrong_answer", result.verdict("2 1").status)
        assertEquals("wrong_answer", result.verdict("1").status)
        assertEquals("unavailable", Outcome("unavailable").verdict("0").status)
    }

    @Test
    fun ratingsRequireEvidence() {
        assertTrue(fallback(emptyList()).all { it.score == null })
        assertTrue(fallback(listOf(mapOf("status" to "unavailable"))).all { it.score == null })
        assertEquals(
            3,
            fallback(listOf(mapOf("status" to "completed", "kind" to "custom"))).last().score,
        )
        fun scores(n: Int) =
            mapper.readTree(
                mapper.writeValueAsString(
                    mapOf(
                        "ratings" to
                            categories.map {
                                mapOf(
                                    "category" to it,
                                    "score" to n,
                                    "feedback" to "Try more examples.",
                                )
                            }
                    )
                )
            )
        assertNull(validated(scores(11), "", emptyList()))
        val missing = validated(scores(8), "", listOf(mapOf("status" to "unavailable")))!!
        for (i in listOf(1, 3, 4)) assertNull(missing[i].score)
        assertEquals(8, validated(scores(8), "", listOf(mapOf("status" to "passed")))!![4].score)
        assertEquals(
            8,
            validated(scores(8), "Candidate: first\nCandidate: next", emptyList())!![1].score,
        )
    }

    @Test
    fun turns() {
        val turns = Turns()
        assertNotNull(turns.cue(false, false, false))
        turns.event("response.done")
        turns.event("input_audio_buffer.speech_started")
        assertNull(turns.cue(true, false, false))
        turns.event("input_audio_buffer.committed")
        assertNotNull(turns.cue(false, false, false))
        turns.event("response.done")
        assertNotNull(turns.cue(true, false, false))
        turns.event("response.done")
        assertNotNull(turns.cue(false, true, false))
        turns.event("response.done")
        assertNull(turns.cue(false, true, true))
    }

    @Test
    fun hostedFailsClosed() {
        val env = MockEnvironment().withProperty("PREP_MODE", "hosted")
        assertThrows(IllegalArgumentException::class.java) { Settings(env) }
        assertThrows(IllegalArgumentException::class.java) {
            Settings(env.withProperty("PREP_MODE", "mistyped"))
        }
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "RUN_LOCAL_COMPILERS", matches = "true")
    fun localCompilers() {
        val runner = Runner(Settings(MockEnvironment()), mapper, HttpClient.newHttpClient())
        val examples =
            mapOf(
                "cpp" to "#include <iostream>\nint main(){int n; std::cin >> n; std::cout << n+1;}",
                "python" to "print(int(input())+1)",
                "java" to
                    "public class Main { public static void main(String[] a){System.out.println(new java.util.Scanner(System.in).nextInt()+1);} }",
                "kotlin" to "fun main(){ println(readLine()!!.toInt()+1) }",
            )
        for ((language, source) in examples) assertEquals(
            "passed",
            runner.run(language, source, "6\n", "7").status,
            language,
        )
    }

    @Test
    fun judgeUsesFullOutput() {
        val api = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val output = "0 ".repeat(200000)
        val encoded = Base64.getEncoder().encodeToString(output.toByteArray())
        val env = testHost("http://127.0.0.1:${api.address.port}")
        val judgeStatus = java.util.concurrent.atomic.AtomicInteger(3)
        val deletes = java.util.concurrent.atomic.AtomicInteger()
        api.createContext("/submissions") { req ->
            val bytes =
                if (req.requestMethod == "POST") {
                    val body = mapper.readTree(req.requestBody)
                    check(
                        !body.has("expected_output") && !body.path("enable_network").asBoolean(true)
                    )
                    """{"token":"task"}"""
                } else if (req.requestMethod == "DELETE") {
                    check(
                        req.requestHeaders.getFirst("X-Auth-User") ==
                            env.getProperty("JUDGE0_DELETE_TOKEN")
                    )
                    deletes.incrementAndGet()
                    "{}"
                } else """{"status":{"id":${judgeStatus.get()}},"stdout":"$encoded"}"""
            val data = bytes.toByteArray()
            req.sendResponseHeaders(200, data.size.toLong())
            req.responseBody.use { it.write(data) }
        }
        val runner = Runner(Settings(env), mapper, HttpClient.newHttpClient())
        api.start()
        try {
            assertEquals("passed", runner.run("kotlin", "", "", output).status)
            assertEquals("wrong_answer", runner.run("kotlin", "", "", output + "1").status)
            for ((code, expected) in
                mapOf(
                    5 to "time_limit",
                    6 to "compile_error",
                    8 to "output_limit",
                    11 to "runtime_error",
                    13 to "unavailable",
                )) {
                judgeStatus.set(code)
                assertEquals(expected, runner.run("java", "", "", null).status)
            }
            assertEquals(7, deletes.get())
        } finally {
            api.stop(0)
        }
        assertEquals("unavailable", runner.run("kotlin", "", "", "").status)
    }
}
