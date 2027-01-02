package roundstride.problems

import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import org.springframework.core.io.ClassPathResource
import org.springframework.stereotype.Component
import roundstride.Settings
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.json.JsonMapper

data class Case(val input: String, val expected: String)

data class Problem(
    val id: String,
    val title: String,
    val minutes: Int,
    val statement: String,
    val input: String,
    val output: String,
    val constraints: String,
    val samples: List<Case>,
    val hints: List<String>,
    val followup: String,
) {
    fun publicView() =
        mapOf(
            "id" to id,
            "title" to title,
            "minutes" to minutes,
            "statement" to statement,
            "input" to input,
            "output" to output,
            "constraints" to constraints,
            "samples" to samples,
        )
}

val starters =
    mapOf(
        "python" to
            "import sys\n\n\ndef main():\n    data = sys.stdin.read().split()\n\n\nif __name__ == '__main__':\n    main()\n",
        "cpp" to
            "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    return 0;\n}\n",
        "java" to
            "import java.io.*;\nimport java.util.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));\n    }\n}\n",
        "kotlin" to "fun main() {\n    val input = System.\u0060in\u0060.bufferedReader()\n}\n",
    )

fun digest(bytes: ByteArray): String =
    java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))

@Component
class Catalog(mapper: JsonMapper, settings: Settings) {
    private val definitions = ClassPathResource("content/problems.json").contentAsByteArray
    val problems = mapper.readValue(definitions, Array<Problem>::class.java).associateBy { it.id }
    private val sample = ClassPathResource("content/development-cases.json").contentAsByteArray
    private val file = settings.option("GRADING_CASES")
    private val raw = if (file.isBlank()) sample else Files.readAllBytes(Path.of(file))
    val version = digest(definitions + raw)
    val cases = mapper.readValue(raw, object : TypeReference<Map<String, List<Case>>>() {})

    init {
        check(listOf(30, 45).all { m -> problems.values.count { it.minutes == m } == 5 })
        check(cases.keys == problems.keys && cases.values.all { it.isNotEmpty() }) {
            "Incomplete grading set"
        }
        if (settings.hosted) {
            val development =
                mapper.readValue(sample, object : TypeReference<Map<String, List<Case>>>() {})
            require(
                problems.all { (id, problem) ->
                    val checks = cases.getValue(id)
                    checks != development[id] &&
                        checks.any { it !in problem.samples && it !in development.getValue(id) }
                }
            ) {
                "Every hosted problem requires private grading cases"
            }
        }
    }

    fun choose(minutes: Int, recent: List<String>): Problem {
        val pool = problems.values.filter { it.minutes == minutes }
        val skip = (recent.size % pool.size).coerceAtLeast(1)
        return pool.filterNot { it.id in recent.take(skip) }.random()
    }
}
