package roundstride

import java.net.http.HttpClient
import java.nio.file.Files
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import roundstride.execution.Runner
import roundstride.problems.Catalog
import roundstride.problems.starters
import tools.jackson.module.kotlin.jacksonMapperBuilder

/** Opt-in only. Execute from a trusted workstation via a tunnel to the isolated staging judge. */
@EnabledIfEnvironmentVariable(named = "RUN_JUDGE_MATRIX", matches = "true")
class JudgeMatrixTest {
    @Test
    fun checkEveryLanguage() {
        fun variable(key: String) = requireNotNull(System.getenv(key)) { "Missing $key" }
        val base = variable("JUDGE0_URL")
        require(base.matches(Regex("""http://127\.0\.0\.1:[0-9]+""")))
        val env = testHost(base)
        for (key in
            listOf("GRADING_CASES", "JUDGE0_TOKEN", "JUDGE0_DELETE_TOKEN") +
                starters.keys.map { "JUDGE0_" + it.uppercase() }) env.setProperty(
            key,
            variable(key),
        )
        val settings = Settings(env)
        val mapper = jacksonMapperBuilder().build()
        val catalog = Catalog(mapper, settings)
        val runner = Runner(settings, mapper, HttpClient.newHttpClient())
        val root = Path.of(variable("JUDGE_SOLUTIONS"))
        val drivers =
            mapOf(
                "python" to Pair("solve.py", "sys.argv[1]"),
                "cpp" to Pair("solve.cpp", "argv[1]"),
                "java" to Pair("Main.java", "args[0]"),
                "kotlin" to Pair("Main.kt", "args[0]"),
            )
        for ((lang, driver) in drivers) {
            val source = Files.readString(root.resolve(driver.first))
            require(driver.second in source)
            for ((id, p) in catalog.problems) {
                val solution =
                    source.replace(
                        driver.second,
                        mapper.writeValueAsString(id.substringBefore('-')),
                    )
                val cases = catalog.cases.getValue(id)
                for ((i, c) in cases.withIndex()) {
                    val result = runner.run(lang, solution, c.input, c.expected)
                    assertEquals("passed", result.status, "$lang $id case $i")
                }
                val sample = p.samples.first().expected
                val literal = mapper.writeValueAsString(sample)
                val wrong =
                    when (lang) {
                        "python" -> "print($literal)"
                        "java" ->
                            "public class Main {public static void main(String[] a){ System.out.print($literal); }}"
                        "cpp" -> "#include <iostream>\nint main(){ std::cout << $literal; }"
                        else -> "fun main() {print($literal)}"
                    }
                val c = cases.first {
                    it.expected.trim().split(Regex("\\s+")) != sample.trim().split(Regex("\\s+"))
                }
                assertEquals(
                    "wrong_answer",
                    runner.run(lang, wrong, c.input, c.expected).status,
                    "$lang $id negative control",
                )
            }
        }
    }
}
