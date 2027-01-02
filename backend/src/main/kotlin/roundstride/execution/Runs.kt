package roundstride.execution

import java.util.UUID
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.bind.annotation.*
import roundstride.*
import roundstride.accounts.Account
import roundstride.interviews.Interviews
import roundstride.problems.digest

data class Submit(
    val controller: UUID,
    val request_id: UUID,
    val revision: Int,
    val sample_id: Int? = null,
    val input: String? = null,
)

@RestController
@RequestMapping("/api/v1/interviews/{id}/runs")
class Runs(
    private val repo: Interviews,
    private val account: Account,
    private val tx: TransactionTemplate,
    private val runner: Runner,
) {
    private val db = repo.db

    @PostMapping
    fun submit(@PathVariable id: UUID, @RequestBody request: Submit): Json {
        val user = account.id()
        val run = request.request_id
        val job = tx.execute {
            val s = repo.get(user, id, true)
            s.requireControl(request.controller, repo.clock.instant())
            if (request.revision != s.revision) stale()
            if ((request.sample_id == null) == (request.input == null)) invalid()
            val sample =
                request.sample_id?.let { index ->
                    repo.catalog.problems.getValue(s.problem!!).samples.getOrNull(index)
                        ?: invalid()
                }
            val input = sample?.input ?: request.input!!.takeIf { it.bytes() <= 16384 } ?: invalid()
            val kind = request.sample_id?.let { "sample-$it" } ?: "custom"
            val hash = digest(input.toByteArray())
            val old =
                db.queryForList(
                    "select kind,revision,input_hash from runs where id=? and interview_id=?",
                    run,
                    id,
                )
            if (old.isNotEmpty()) {
                val first = old.single()
                if (
                    first["kind"] != kind ||
                        first["revision"] != s.revision ||
                        first["input_hash"] != hash
                )
                    stale()
                return@execute null
            }
            if (
                db.queryForObject(
                    """select count(*)>=60 or coalesce(bool_or(status='pending'),false)
                    from runs where interview_id=?""",
                    Boolean::class.java,
                    id,
                )!!
            )
                throw ProblemResponse(
                    429,
                    "Wait for the current run. Each interview allows up to 60 runs.",
                )
            if (
                db.update(
                    """insert into runs(id,interview_id,revision,kind,input_hash) values(?,?,?,?,?)
                    on conflict do nothing""",
                    run,
                    id,
                    s.revision,
                    kind,
                    hash,
                ) != 1
            )
                stale()
            Triple(s, input, sample?.expected)
        }
        if (job != null)
            Thread.startVirtualThread {
                val (s, input, expected) = job
                val out = runner.run(s.language, s.source, input, expected)
                val result =
                    repo.mapper.writeValueAsString(
                        mapOf(
                            "stdout" to out.stdout.take(16384),
                            "stderr" to out.stderr,
                            "expected" to expected,
                        )
                    )
                tx.executeWithoutResult {
                    val current = repo.get(user, id, true)
                    db.update(
                        "update runs set status=?,result=?::jsonb where id=? and status='pending'",
                        out.status,
                        result.takeIf { current.state == "active" },
                        run,
                    )
                }
            }
        return mapOf("id" to run, "revision" to request.revision)
    }

    @GetMapping("/{run}")
    fun result(@PathVariable id: UUID, @PathVariable run: UUID): Json {
        val data =
            db.queryForList(
                    """select r.revision,r.kind,r.status,r.result::text as result
            from runs r join interviews i on i.id=r.interview_id where i.owner=? and i.id=? and r.id=?""",
                    account.id(),
                    id,
                    run,
                )
                .singleOrNull() ?: missing()
        return data + ("result" to data["result"]?.let { repo.mapper.readTree(it.toString()) })
    }
}
