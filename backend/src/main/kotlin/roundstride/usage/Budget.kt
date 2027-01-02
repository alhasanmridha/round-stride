package roundstride.usage

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Clock
import java.time.ZoneOffset
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import roundstride.*
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper

@Service
class Budget(
    private val db: JdbcTemplate,
    private val settings: Settings,
    private val mapper: JsonMapper,
    private val clock: Clock,
) {
    private fun rate(name: String, fallback: String): BigDecimal =
        settings.option(name, fallback).toBigDecimal().also { require(it.signum() > 0) }

    val failedSetup = rate("FAILED_SETUP_USD", "0.02")
    private val short = rate("RESERVE_30_USD", "1.50")
    private val long = rate("RESERVE_45_USD", "2.25")
    val reportHold = if (settings.live) rate("RESERVE_REPORT_USD", "0.10") else BigDecimal.ZERO
    private val audioIn = rate("AUDIO_INPUT_PER_M", "10")
    private val audioOut = rate("AUDIO_OUTPUT_PER_M", "20")
    private val textIn = rate("TEXT_INPUT_PER_M", "0.60")
    private val textOut = rate("TEXT_OUTPUT_PER_M", "2.40")
    private val evaluationIn = rate("REPORT_INPUT_PER_M", "0.10")
    private val evaluationOut = rate("REPORT_OUTPUT_PER_M", "0.50")
    private val transcription = rate("TRANSCRIPTION_PER_MIN", "0.0045")

    // Serialize new reservations only. No provider I/O is allowed in this transaction.
    fun lockAdmission() = db.execute("select pg_advisory_xact_lock(9143281)")

    fun reserve(id: UUID, minutes: Int): BigDecimal {
        val paused =
            settings
                .option("PAUSE_FILE")
                .takeIf { it.isNotBlank() }
                ?.let { java.io.File(it).exists() }
        if (paused == true || settings.option("PAUSE_STARTS") == "true")
            throw ProblemResponse(503, "New starts are temporarily paused.")
        val busy =
            db.queryForObject(
                "select count(*) from interviews where id<>? and state in ('preparing','active','discussion')",
                Int::class.java,
                id,
            )!!
        if (busy >= settings.maxInterviews)
            throw ProblemResponse(503, "All interview slots are busy. Please try later.")
        if (!settings.live) return BigDecimal.ZERO
        val hold = reportHold + if (minutes == 30) short else long
        val first =
            clock.instant().utcDate().withDayOfMonth(1).atStartOfDay().atOffset(ZoneOffset.UTC)
        val committed =
            db.queryForObject(
                """select coalesce((select sum(cost) from provider_usage where charged_at>=?),0) +
                coalesce((select sum(reserved) from interviews where id<>?),0)""",
                BigDecimal::class.java,
                first,
                id,
            )!!
        if (committed + hold > settings.monthly)
            throw ProblemResponse(
                503,
                "The interview budget is reserved. Your attempt is still available.",
            )
        return hold
    }

    // Count cached input at the full rate for a conservative estimate.
    fun price(usage: JsonNode, evaluation: Boolean): BigDecimal {
        fun count(side: String) = usage.path(side + "_tokens").asLong(0).coerceAtLeast(0)
        fun audio(side: String) =
            usage
                .path(side + "_token_details")
                .path("audio_tokens")
                .asLong(0)
                .coerceIn(0, count(side))
        val cost =
            if (evaluation)
                evaluationIn * count("input").toBigDecimal() +
                    evaluationOut * count("output").toBigDecimal()
            else
                audioIn * audio("input").toBigDecimal() +
                    audioOut * audio("output").toBigDecimal() +
                    textIn * (count("input") - audio("input")).toBigDecimal() +
                    textOut * (count("output") - audio("output")).toBigDecimal()
        return cost.movePointLeft(6).setScale(6, RoundingMode.UP)
    }

    fun transcriptionCost(millis: Long) =
        (transcription * millis.coerceAtLeast(0).toBigDecimal()).divide(
            60000.toBigDecimal(),
            6,
            RoundingMode.UP,
        )

    @Transactional
    fun record(id: UUID, key: String, model: String, units: Any, cost: BigDecimal) {
        val saved =
            db.update(
                """insert into provider_usage(event_id,interview_id,model,units,cost)
            values(?,?,?,?::jsonb,?) on conflict do nothing""",
                key,
                id,
                model,
                mapper.writeValueAsString(units),
                cost,
            )
        if (saved == 1)
            db.update(
                """update interviews set reserved=greatest(?,reserved-?)
            where id=? and state in ('preparing','active','discussion')""",
                reportHold,
                cost,
                id,
            )
    }
}
