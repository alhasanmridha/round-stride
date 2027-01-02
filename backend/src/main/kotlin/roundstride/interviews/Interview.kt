package roundstride.interviews

import java.time.Clock
import java.time.Instant
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.RowMapper
import org.springframework.stereotype.Repository
import roundstride.*
import roundstride.problems.Catalog
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

data class Interview(
    val id: UUID,
    val owner: UUID,
    val state: String,
    val language: String,
    val minutes: Int,
    val controller: UUID?,
    val problem: String?,
    val started: Instant?,
    val deadline: Instant?,
    val source: String,
    val revision: Int,
    val edited: Instant,
    val warned: Boolean,
    val notes: String,
    val checks: List<String>,
    val version: String,
    val report: JsonNode?,
) {
    fun requireControl(tab: UUID, now: Instant, discussion: Boolean = false) {
        if (
            controller != tab ||
                deadline == null ||
                deadline <= now ||
                !(state == "active" || (discussion && state == "discussion"))
        )
            stale()
    }
}

const val OPEN = "state in ('preparing','active','discussion')"

@Repository
class Interviews(
    val db: JdbcTemplate,
    val mapper: JsonMapper,
    val clock: Clock,
    val catalog: Catalog,
) {
    val row = RowMapper { r, _ ->
        Interview(
            r.getObject("id", UUID::class.java),
            r.getObject("owner", UUID::class.java),
            r.getString("state"),
            r.getString("language"),
            r.getInt("minutes"),
            r.getObject("controller", UUID::class.java),
            r.getString("problem"),
            r.getTimestamp("started_at")?.toInstant(),
            r.getTimestamp("deadline")?.toInstant(),
            r.getString("source"),
            r.getInt("revision"),
            r.getTimestamp("edited_at").toInstant(),
            r.getBoolean("warned"),
            r.getString("notes"),
            mapper.readTree(r.getString("checks")).asSequence().map { it.asString() }.toList(),
            r.getString("case_version"),
            r.getString("report")?.let { mapper.readTree(it) },
        )
    }

    fun get(user: UUID, id: UUID, lock: Boolean = false): Interview =
        db.query(
                "select * from interviews where owner=? and id=?" + if (lock) " for update" else "",
                row,
                user,
                id,
            )
            .singleOrNull() ?: missing()

    fun open(user: UUID, lock: Boolean = false): Interview? =
        db.query(
                "select * from interviews where owner=? and $OPEN" +
                    if (lock) " for update" else "",
                row,
                user,
            )
            .singleOrNull()

    fun view(s: Interview): Json {
        if (s.state == "preparing") return mapOf("id" to s.id, "state" to s.state)
        val p = catalog.problems.getValue(requireNotNull(s.problem))
        return mapOf(
            "id" to s.id,
            "state" to s.state,
            "language" to s.language,
            "minutes" to s.minutes,
            "revision" to s.revision,
            "source" to s.source,
            "report" to s.report,
            "problem" to p.publicView(),
            "started_at" to s.started,
            "deadline" to s.deadline,
            "server_time" to clock.instant(),
            "followup" to p.followup.takeIf { s.state == "discussion" },
        )
    }
}
