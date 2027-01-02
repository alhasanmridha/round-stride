package roundstride.interviews

import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneOffset
import java.time.temporal.TemporalAdjusters
import java.util.UUID
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.*
import roundstride.*
import roundstride.accounts.Account
import roundstride.problems.starters
import roundstride.usage.Budget
import roundstride.voice.Voice

fun monday(now: Instant) = now.utcDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))

data class Options(val minutes: Int, val language: String)

data class Start(val controller: UUID, val minutes: Int, val language: String)

data class Edit(val controller: UUID, val revision: Int, val source: String)

@RestController
@RequestMapping("/api/v1")
class InterviewApi(
    private val repo: Interviews,
    private val account: Account,
    private val budget: Budget,
    private val voice: Voice,
) {
    private val db = repo.db

    private fun used(owner: UUID, time: Instant) =
        db.queryForObject(
            "select exists(select 1 from interviews where owner=? and charge_week=?)",
            Boolean::class.java,
            owner,
            monday(time),
        )!!

    @GetMapping("/me")
    fun me(): Json {
        val owner = account.id()
        val now = repo.clock.instant()
        val active = repo.open(owner)?.takeUnless { it.state == "preparing" }
        return mapOf(
            "active" to active?.let(repo::view),
            "eligible" to (active == null && !used(owner, now)),
            "reset" to monday(now).plusDays(7).atStartOfDay().toInstant(ZoneOffset.UTC),
        )
    }

    @GetMapping("/interviews")
    fun history(): List<Json> =
        db.query(
            """select id, language, minutes, started_at, state, problem from interviews where owner=?
            and state in ('scoring','complete') order by started_at desc limit 100""",
            { r, _ ->
                val problem = repo.catalog.problems.getValue(r.getString("problem"))
                mapOf(
                    "id" to r.getString("id"),
                    "language" to r.getString("language"),
                    "minutes" to r.getInt("minutes"),
                    "started_at" to r.getTimestamp("started_at").toInstant(),
                    "state" to r.getString("state"),
                    "problem" to problem.id,
                    "title" to problem.title,
                )
            },
            account.id(),
        )

    @GetMapping("/interviews/{id}", "/interviews/{id}/report")
    fun get(@PathVariable id: UUID) = repo.view(repo.get(account.id(), id))

    @PostMapping("/interviews")
    @Transactional
    fun prepare(@RequestBody options: Options): Json {
        val owner = account.id()
        if (options.language !in starters || options.minutes !in listOf(30, 45)) invalid()
        budget.lockAdmission()
        val previous = repo.open(owner, true)
        if (previous != null && previous.state != "preparing") return repo.view(previous)
        if (used(owner, repo.clock.instant()))
            throw ProblemResponse(429, "Your next interview is available Monday at 00:00 UTC.")
        val id = previous?.id ?: UUID.randomUUID()
        val reservation = budget.reserve(id, options.minutes)
        db.update(
            """insert into interviews(id,owner,minutes,language,case_version,reserved)
            values (?,?,?,?,?,?) on conflict(id) do update set created_at=now(), minutes=excluded.minutes,
            language=excluded.language, reserved=excluded.reserved, controller=case when
            (interviews.minutes,interviews.language)=(excluded.minutes,excluded.language)
            then interviews.controller end""",
            id,
            owner,
            options.minutes,
            options.language,
            repo.catalog.version,
            reservation,
        )
        return mapOf("id" to id, "state" to "preparing")
    }

    @PostMapping("/interviews/{id}/start")
    @Transactional
    fun start(@PathVariable id: UUID, @RequestBody request: Start): Json {
        val owner = account.id()
        val s = repo.get(owner, id, true)
        if (
            s.controller != request.controller ||
                s.minutes != request.minutes ||
                s.language != request.language
        )
            stale()
        if (s.state != "preparing") return repo.view(s)
        if (!voice.ready(id, request.controller)) unavailable()
        val now = repo.clock.instant()
        if (used(owner, now)) throw ProblemResponse(429, "Your weekly interview is already used.")
        val recent =
            db.queryForList(
                """select problem from interviews where owner=? and minutes=?
            and problem is not null order by started_at desc""",
                String::class.java,
                owner,
                s.minutes,
            )
        val problem = repo.catalog.choose(s.minutes, recent.filterNotNull())
        db.update(
            """update interviews set state='active', problem=?, started_at=?, deadline=?,
            charge_week=?,source=?,edited_at=now() where id=?""",
            problem.id,
            now.atOffset(ZoneOffset.UTC),
            now.plusSeconds(60L * s.minutes).atOffset(ZoneOffset.UTC),
            monday(now),
            starters.getValue(s.language),
            id,
        )
        return repo.view(repo.get(owner, id))
    }

    @PutMapping("/interviews/{id}/draft")
    @Transactional
    fun save(@PathVariable id: UUID, @RequestBody edit: Edit) = update(id, edit, "active")

    @PostMapping("/interviews/{id}/discuss")
    @Transactional
    fun discuss(@PathVariable id: UUID, @RequestBody edit: Edit) = update(id, edit, "discussion")

    @PostMapping("/interviews/{id}/finish")
    @Transactional
    fun finish(@PathVariable id: UUID, @RequestBody edit: Edit) = update(id, edit, "scoring")

    private fun update(id: UUID, edit: Edit, target: String): Json {
        val owner = account.id()
        val s = repo.get(owner, id, true)
        if (target == "scoring" && s.state in listOf("scoring", "complete")) return repo.view(s)
        val now = repo.clock.instant()
        s.requireControl(edit.controller, now, target == "scoring")
        if (edit.source.bytes() > 65536 || '\u0000' in edit.source) invalid()
        if (edit.revision != s.revision && edit.source != s.source) stale()
        val source = if (s.state == "discussion") s.source else edit.source
        val state =
            if (target == "discussion" && s.deadline!! <= now.plusSeconds(90)) "scoring" else target
        db.update(
            """update interviews set revision=revision+(source<>?)::int,source=?,edited_at=now(),state=?,
            ended_at=case when ? then now() end, reserved=case when ? then ? else reserved end where id=?""",
            source,
            source,
            state,
            state == "scoring",
            state == "scoring",
            budget.reportHold,
            id,
        )
        return repo.view(repo.get(owner, id))
    }
}
