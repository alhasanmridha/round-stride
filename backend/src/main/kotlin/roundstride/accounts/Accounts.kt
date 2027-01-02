package roundstride.accounts

import jakarta.servlet.http.HttpServletRequest
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.mail.SimpleMailMessage
import org.springframework.mail.javamail.JavaMailSender
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken
import org.springframework.security.web.csrf.CsrfToken
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.bind.annotation.*
import roundstride.*
import roundstride.problems.digest

@Component
class Account(
    private val db: JdbcTemplate,
    private val settings: Settings,
    private val request: HttpServletRequest,
) {
    fun email(): String? {
        val auth =
            SecurityContextHolder.getContext().authentication as? OAuth2AuthenticationToken
                ?: return null
        if (auth.authorizedClientRegistrationId != "roundstride") return null
        return auth.name.lowercase().takeIf { allowed(it) }
    }

    fun allowed(email: String) =
        db.queryForObject(
            "select exists(select 1 from beta_allowlist where email=?)",
            Boolean::class.java,
            email,
        )!!

    fun id(): UUID {
        if (!settings.accounts)
            return request.getSession(false)?.getAttribute("demo") as? UUID ?: denied()
        val email = email() ?: denied()
        return db.queryForList("select id from accounts where email=?", UUID::class.java, email)
            .singleOrNull() ?: denied()
    }

    fun demo() {
        check(!settings.accounts)
        if (request.session.getAttribute("demo") == null) {
            val id = UUID.randomUUID()
            db.update("insert into accounts(id,email) values(?,?)", id, "$id@practice.invalid")
            request.session.setAttribute("demo", id)
        }
    }

    fun throttle(kind: String, email: String) {
        for ((key, limit) in listOf("user-$email" to 8, "ip-${request.remoteAddr}" to 40)) {
            val count =
                db.queryForObject(
                    """insert into auth_limits values(?,1,now()+interval '15 minutes')
                on conflict(bucket) do update set attempts=case when auth_limits.expires_at<=now()
                then 1 else auth_limits.attempts+1 end, expires_at=case when auth_limits.expires_at<=now()
                then excluded.expires_at else auth_limits.expires_at end returning attempts""",
                    Int::class.java,
                    digest("$kind-$key".toByteArray()),
                )!!
            if (count > limit) throw ProblemResponse(429, "Please wait before trying again.")
        }
    }

    @Transactional
    fun google(email: String, subject: String, verified: Boolean, linking: String?) {
        if (!verified || !allowed(email) || (linking != null && linking != email)) denied()
        db.update(
            "insert into accounts(id,email,google_sub) values(?,?,?) on conflict do nothing",
            UUID.randomUUID(),
            email,
            subject,
        )
        if (linking == email)
            db.update(
                "update accounts set google_sub=? where email=? and google_sub is null",
                subject,
                email,
            )
        if (
            db.queryForObject(
                "select count(*) from accounts where email=? and google_sub=?",
                Int::class.java,
                email,
                subject,
            ) != 1
        )
            denied()
    }

    @Scheduled(fixedDelay = 3600000)
    fun clean() {
        db.update("delete from email_tokens where expires_at<=now()")
        db.update("delete from auth_limits where expires_at<=now()")
        db.update(
            """delete from oauth2_authorization where
            greatest(authorization_code_expires_at,access_token_expires_at,oidc_id_token_expires_at)<now()"""
        )
    }
}

data class EmailRequest(val email: String, val purpose: String)

data class SetPassword(val token: String, val password: String)

@RestController
@RequestMapping("/api/v1")
class Accounts(
    private val account: Account,
    private val settings: Settings,
    private val db: JdbcTemplate,
    private val mail: JavaMailSender,
    private val encoder: PasswordEncoder,
) {
    @GetMapping("/config")
    fun config(csrf: CsrfToken): Json {
        if (!settings.accounts) account.demo()
        return mapOf(
            "local" to !settings.accounts,
            "voice" to settings.live,
            "email" to account.email(),
            "google" to settings.option("GOOGLE_CLIENT_ID").isNotBlank(),
            "csrf" to csrf.token,
        )
    }

    @PostMapping("/account/google")
    fun link(request: HttpServletRequest): Json {
        request.session.setAttribute("linkGoogle", account.email() ?: denied())
        return mapOf("ok" to true)
    }

    @PostMapping("/account/email")
    fun email(@RequestBody form: EmailRequest): Json {
        if (!settings.accounts) missing()
        val email = form.email.trim().lowercase()
        val purpose = form.purpose
        if (
            purpose !in listOf("register", "reset", "link") ||
                email.length !in 3..254 ||
                !email.matches(Regex("[^\\s@]+@[^\\s@]+"))
        )
            invalid()
        if (purpose == "link" && account.email() != email) denied()
        account.throttle("email", email)
        val ok = mapOf("ok" to true)
        if (!account.allowed(email)) return ok
        val existing =
            db.queryForList(
                    "select password_hash is not null from accounts where email=?",
                    Boolean::class.java,
                    email,
                )
                .singleOrNull()
        if (
            (purpose == "register" && existing != null) ||
                (purpose == "reset" && existing != true) ||
                (purpose == "link" && existing != false)
        )
            return ok
        val token =
            Base64.getUrlEncoder().withoutPadding().encodeToString(SecureRandom().generateSeed(32))
        db.update(
            "insert into email_tokens values(?,?,?,now()+interval '20 minutes')",
            digest(token.toByteArray()),
            email,
            purpose,
        )
        val message = SimpleMailMessage()
        message.from = settings.from
        message.setTo(email)
        message.subject = "Set your Roundstride password"
        message.text =
            "Use this link within 20 minutes to set your password.\n\n${settings.origin}/#password=$token\n\nIf you didn't request this, ignore this email."
        try {
            mail.send(message)
        } catch (_: org.springframework.mail.MailException) {
            // Avoid leaking the recipient or account eligibility via the API or provider exception.
            db.update("delete from email_tokens where digest=?", digest(token.toByteArray()))
            System.err.println("Email delivery failed. Check SMTP service health.")
        }
        return ok
    }

    @PostMapping("/account/password")
    @Transactional
    fun password(@RequestBody form: SetPassword): Json {
        if (!settings.accounts) missing()
        if (form.password.length < 12 || form.password.bytes() > 72 || form.token.length != 43)
            invalid()
        val result =
            db.queryForList(
                    """delete from email_tokens where digest=?
            and expires_at>now() returning email,purpose""",
                    digest(form.token.toByteArray()),
                )
                .singleOrNull() ?: throw ProblemResponse(422, "This link is invalid or expired.")
        val email = result["email"] as String
        val password = requireNotNull(encoder.encode(form.password))
        val changed =
            when (result["purpose"]) {
                "register" ->
                    db.update(
                        "insert into accounts(id,email,password_hash) values(?,?,?) on conflict do nothing",
                        UUID.randomUUID(),
                        email,
                        password,
                    )
                "reset" ->
                    db.update(
                        "update accounts set password_hash=? where email=? and password_hash is not null",
                        password,
                        email,
                    )
                else ->
                    db.update(
                        "update accounts set password_hash=? where email=? and password_hash is null",
                        password,
                        email,
                    )
            }
        if (changed != 1) invalid()
        db.update("delete from email_tokens where email=?", email)
        if (result["purpose"] == "reset")
            db.update("delete from spring_session where principal_name=?", email)
        return mapOf("ok" to true)
    }
}
