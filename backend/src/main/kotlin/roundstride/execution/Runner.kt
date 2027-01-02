package roundstride.execution

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import org.springframework.stereotype.Service
import roundstride.Settings
import roundstride.problems.starters
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

data class Outcome(val status: String, val stdout: String = "", val stderr: String = "") {
    fun verdict(expected: String?): Outcome {
        if (status != "completed" || expected == null) return this
        val words = Regex("\\S+")
        val actual = words.findAll(stdout).map { it.value }.iterator()
        val match =
            words.findAll(expected).all { actual.hasNext() && actual.next() == it.value } &&
                !actual.hasNext()
        return copy(status = if (match) "passed" else "wrong_answer")
    }
}

private val offline =
    Outcome("unavailable", stderr = "Execution service unavailable. Please try again.")

@Service
class Runner(
    private val settings: Settings,
    private val mapper: JsonMapper,
    private val http: HttpClient,
) {
    // Only one background compile can occupy the two execution slots.
    private val slots = Semaphore(2, true)
    private val languages =
        if (settings.hosted)
            starters.keys.associateWith {
                settings.required("JUDGE0_" + it.uppercase()).toInt()
            }
        else emptyMap()

    fun run(language: String, source: String, input: String, expected: String?): Outcome {
        if (!slots.tryAcquire(40, TimeUnit.SECONDS)) return offline
        return try {
            val result =
                if (settings.hosted) judge(language, source, input)
                else local(language, source, input)
            result.verdict(expected)
        } catch (_: Exception) {
            offline
        } finally {
            slots.release()
        }
    }

    private fun local(language: String, source: String, input: String): Outcome {
        check(!settings.hosted)
        val process =
            ProcessBuilder(
                    "docker",
                    "run",
                    "--rm",
                    "--pull=never",
                    "-i",
                    "--network=none",
                    "--read-only",
                    "--cap-drop=ALL",
                    "--security-opt=no-new-privileges",
                    "--pids-limit=96",
                    "--memory=768m",
                    "--memory-swap=768m",
                    "--cpus=1",
                    "--ulimit",
                    "fsize=16777216:16777216",
                    "--user=65534:65534",
                    "--tmpfs",
                    "/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777",
                    "better-prep-runner:dev",
                )
                .redirectError(ProcessBuilder.Redirect.DISCARD)
                .start()
        try {
            val reply = CompletableFuture.supplyAsync {
                process.inputStream.use { it.readNBytes(512 * 1024) }
            }
            process.outputStream.use {
                it.write(
                    mapper.writeValueAsBytes(
                        mapOf(
                            "language" to language,
                            "source" to source,
                            "input" to input,
                        )
                    )
                )
            }
            if (!process.waitFor(35, TimeUnit.SECONDS) || process.exitValue() != 0) return offline
            return mapper.readValue(reply.get(2, TimeUnit.SECONDS), Outcome::class.java)
        } finally {
            if (process.isAlive) process.destroyForcibly()
        }
    }

    private fun judge(language: String, source: String, input: String): Outcome {
        fun encode(text: String) = Base64.getEncoder().encodeToString(text.toByteArray())
        fun exchange(path: String, body: ByteArray? = null): JsonNode {
            val url = settings.required("JUDGE0_URL").trimEnd('/') + "/submissions" + path
            val builder =
                HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(12))
                    .header("X-Auth-Token", settings.required("JUDGE0_TOKEN"))
            if (body != null)
                builder
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
            val response = http.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray())
            check(response.statusCode() in 200..299)
            return mapper.readTree(response.body())
        }
        val submission =
            mapOf(
                "language_id" to languages.getValue(language),
                "source_code" to encode(source),
                "stdin" to encode(input),
                "cpu_time_limit" to 4,
                "wall_time_limit" to 10,
                "memory_limit" to 512000,
                "max_file_size" to 2048,
                "max_processes_and_or_threads" to 64,
                "enable_network" to false,
            )
        val token =
            exchange("?base64_encoded=true&wait=false", mapper.writeValueAsBytes(submission))
                .path("token")
                .asString()
                .also { require(it.matches(Regex("[A-Za-z0-9-]+"))) }
        try {
            val limit = System.nanoTime() + TimeUnit.SECONDS.toNanos(45)
            while (System.nanoTime() < limit) {
                Thread.sleep(500)
                val result =
                    exchange(
                        "/$token?base64_encoded=true&fields=status,stdout,stderr,compile_output"
                    )
                val status =
                    when (result.path("status").path("id").asInt()) {
                        1,
                        2 -> continue
                        3 -> "completed"
                        4 -> "wrong_answer"
                        5 -> "time_limit"
                        6 -> "compile_error"
                        8 -> "output_limit"
                        7,
                        9,
                        10,
                        11,
                        12,
                        14 -> "runtime_error"
                        else -> return offline
                    }
                fun field(name: String) =
                    result
                        .path(name)
                        .takeIf { it.isString }
                        ?.let {
                            String(Base64.getMimeDecoder().decode(it.asString()), Charsets.UTF_8)
                        }
                        .orEmpty()
                return Outcome(
                    status,
                    field("stdout"),
                    (field("compile_output") + field("stderr")).take(16384),
                )
            }
            return offline
        } finally {
            // Both the submitted input and stdout may contain hidden case data.
            val cleanup =
                HttpRequest.newBuilder(
                        URI.create(
                            settings.required("JUDGE0_URL").trimEnd('/') +
                                "/submissions/$token?base64_encoded=true"
                        )
                    )
                    .header("X-Auth-Token", settings.required("JUDGE0_TOKEN"))
                    .header("X-Auth-User", settings.required("JUDGE0_DELETE_TOKEN"))
                    .timeout(Duration.ofSeconds(8))
                    .DELETE()
                    .build()
            val deleted = runCatching {
                http.send(cleanup, HttpResponse.BodyHandlers.discarding()).statusCode()
            }
                .getOrNull()
            if (deleted == null || deleted !in 200..299 && deleted != 404)
                System.err.println(
                    "Judge0 cleanup incomplete. Check the private runner retention policy."
                )
        }
    }
}
