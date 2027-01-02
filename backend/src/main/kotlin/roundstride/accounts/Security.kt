package roundstride.accounts

import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import com.nimbusds.jose.jwk.source.JWKSource
import com.nimbusds.jose.proc.SecurityContext
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import java.nio.file.Files
import java.nio.file.Path
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPrivateCrtKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.RSAPublicKeySpec
import java.util.Base64
import java.util.UUID
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.annotation.Order
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.security.config.Customizer
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.core.authority.FactorGrantedAuthority
import org.springframework.security.core.userdetails.User
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.core.userdetails.UsernameNotFoundException
import org.springframework.security.crypto.factory.PasswordEncoderFactories
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService
import org.springframework.security.oauth2.client.registration.*
import org.springframework.security.oauth2.core.*
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser
import org.springframework.security.oauth2.server.authorization.JdbcOAuth2AuthorizationService
import org.springframework.security.oauth2.server.authorization.client.*
import org.springframework.security.oauth2.server.authorization.settings.AuthorizationServerSettings
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.authentication.LoginUrlAuthenticationEntryPoint
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter
import org.springframework.security.web.util.matcher.MediaTypeRequestMatcher
import org.springframework.web.filter.OncePerRequestFilter
import roundstride.ProblemResponse
import roundstride.Settings

@Configuration
class Security(private val settings: Settings, private val account: Account) {
    private val origin = settings.origin
    private val secret = settings.option("CLIENT_SECRET", UUID.randomUUID().toString())
    private val callback = "$origin/login/oauth2/code/roundstride"

    @Bean
    fun encoder(): PasswordEncoder = PasswordEncoderFactories.createDelegatingPasswordEncoder()

    @Bean
    fun users(db: JdbcTemplate) = UserDetailsService { input ->
        val email = input.trim().lowercase()
        val hash =
            db.queryForList(
                    """select password_hash from accounts join beta_allowlist using(email)
            where email=? and password_hash is not null""",
                    String::class.java,
                    email,
                )
                .singleOrNull() ?: throw UsernameNotFoundException("Invalid login")
        User.withUsername(email).password(hash).roles("CANDIDATE").build()
    }

    @Bean
    fun clients(encoder: PasswordEncoder): RegisteredClientRepository =
        InMemoryRegisteredClientRepository(
            RegisteredClient.withId("web")
                .clientId("web")
                .clientSecret(requireNotNull(encoder.encode(secret)))
                .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri(callback)
                .scope("openid")
                .build()
        )

    @Bean
    fun authorizations(db: JdbcTemplate, clients: RegisteredClientRepository) =
        JdbcOAuth2AuthorizationService(db, clients)

    @Bean
    fun issuer(): AuthorizationServerSettings =
        AuthorizationServerSettings.builder().issuer(origin).build()

    @Bean
    fun keys(): JWKSource<SecurityContext> {
        val path = settings.option("SIGNING_KEY")
        val factory = KeyFactory.getInstance("RSA")
        val key =
            if (path.isEmpty())
                KeyPairGenerator.getInstance("RSA")
                    .apply { initialize(2048) }
                    .generateKeyPair()
                    .private
            else {
                val encoded =
                    Files.readString(Path.of(path))
                        .lines()
                        .filterNot { it.startsWith("---") }
                        .joinToString("")
                factory.generatePrivate(PKCS8EncodedKeySpec(Base64.getDecoder().decode(encoded)))
            }
                as RSAPrivateCrtKey
        val public =
            factory.generatePublic(RSAPublicKeySpec(key.modulus, key.publicExponent))
                as RSAPublicKey
        val set = JWKSet(RSAKey.Builder(public).privateKey(key).keyIDFromThumbprint().build())
        return JWKSource { selector, _ -> selector.select(set) }
    }

    @Bean
    fun providers(): ClientRegistrationRepository {
        val app =
            ClientRegistration.withRegistrationId("roundstride")
                .clientId("web")
                .clientSecret(secret)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .authorizationUri("$origin/oauth2/authorize")
                .tokenUri("$origin/oauth2/token")
                .jwkSetUri("$origin/oauth2/jwks")
                .issuerUri(origin)
                .redirectUri(callback)
                .scope("openid")
                .userNameAttributeName("sub")
                .clientName("Roundstride")
                .build()
        val providers = mutableListOf(app)
        if (settings.option("GOOGLE_CLIENT_ID").isNotBlank()) {
            providers +=
                org.springframework.security.config.oauth2.client.CommonOAuth2Provider.GOOGLE
                    .getBuilder("google")
                    .clientId(settings.required("GOOGLE_CLIENT_ID"))
                    .clientSecret(settings.required("GOOGLE_CLIENT_SECRET"))
                    .redirectUri("$origin/login/oauth2/code/google")
                    .apply {
                        // Only the loopback account test may substitute the upstream identity
                        // server.
                        if (
                            settings.mode == "accounts" &&
                                settings.option("MOCK_GOOGLE_PORT").isNotBlank()
                        ) {
                            val port = settings.required("MOCK_GOOGLE_PORT").toInt()
                            require(port in 1024..65535)
                            val base = "http://127.0.0.1:$port"
                            authorizationUri("$base/authorize")
                            tokenUri("$base/token")
                            userInfoUri("$base/userinfo")
                            jwkSetUri("$base/keys")
                            issuerUri(base)
                        }
                    }
                    .build()
        }
        return InMemoryClientRegistrationRepository(providers)
    }

    @Bean
    @Order(1)
    fun authorization(http: HttpSecurity): SecurityFilterChain {
        http.oauth2AuthorizationServer { server ->
            http.securityMatcher(server.endpointsMatcher)
            server.oidc(Customizer.withDefaults())
        }
        http
            .authorizeHttpRequests { it.anyRequest().authenticated() }
            .exceptionHandling {
                it.defaultAuthenticationEntryPointFor(
                    LoginUrlAuthenticationEntryPoint("/?signin"),
                    MediaTypeRequestMatcher(MediaType.TEXT_HTML),
                )
            }
        return http.build()
    }

    @Bean
    @Order(2)
    fun webSecurity(http: HttpSecurity, request: HttpServletRequest): SecurityFilterChain {
        val oidc = OidcUserService()
        http
            .authorizeHttpRequests {
                it.requestMatchers(
                        "/",
                        "/index.html",
                        "/assets/**",
                        "/roundstride.svg",
                        "/error",
                        "/actuator/health",
                        "/api/v1/config",
                        "/api/v1/account/**",
                        "/login",
                        "/login/**",
                        "/oauth2/**",
                    )
                    .permitAll()
                if (settings.accounts) it.anyRequest().authenticated()
                else it.anyRequest().permitAll()
            }
            .exceptionHandling { it.authenticationEntryPoint { _, res, _ -> res.sendError(401) } }
            .formLogin {
                it.loginPage("/?signin")
                    .loginProcessingUrl("/login")
                    .defaultSuccessUrl("/oauth2/authorization/roundstride", true)
                    .failureUrl("/?signin&error")
            }
            .oauth2Login { login ->
                login
                    .loginPage("/?signin")
                    .userInfoEndpoint { info ->
                        info.oidcUserService { source ->
                            val user = oidc.loadUser(source)
                            if (source.clientRegistration.registrationId == "google") {
                                val email =
                                    user.email?.lowercase()
                                        ?: throw OAuth2AuthenticationException("missing_email")
                                val link = request.session.getAttribute("linkGoogle") as? String
                                request.session.removeAttribute("linkGoogle")
                                try {
                                    account.google(
                                        email,
                                        requireNotNull(user.subject),
                                        user.emailVerified == true,
                                        link?.takeIf { account.email() == it },
                                    )
                                } catch (_: ProblemResponse) {
                                    throw OAuth2AuthenticationException("access_denied")
                                }
                                // The local issuer derives auth_time from the completed upstream
                                // authorization-code factor after a JDBC round-trip.
                                val factor =
                                    FactorGrantedAuthority.fromAuthority(
                                        FactorGrantedAuthority.AUTHORIZATION_CODE_AUTHORITY
                                    )
                                DefaultOidcUser(
                                    user.authorities + factor,
                                    user.idToken,
                                    user.userInfo,
                                    "email",
                                )
                            } else user
                        }
                    }
                    .successHandler { _, response, auth ->
                        val google =
                            (auth
                                    as
                                    org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken)
                                .authorizedClientRegistrationId == "google"
                        response.sendRedirect(
                            if (google) "/oauth2/authorization/roundstride" else "/"
                        )
                    }
                    .failureUrl("/?signin&error")
            }
            .logout { it.logoutSuccessUrl("/") }
        http.addFilterBefore(
            object : OncePerRequestFilter() {
                override fun doFilterInternal(
                    req: HttpServletRequest,
                    res: HttpServletResponse,
                    chain: FilterChain,
                ) {
                    if (req.method == "POST" && req.servletPath == "/login") {
                        try {
                            account.throttle(
                                "login",
                                req.getParameter("username").orEmpty().trim().lowercase(),
                            )
                        } catch (_: ProblemResponse) {
                            res.sendError(429)
                            return
                        }
                    }
                    chain.doFilter(req, res)
                }
            },
            UsernamePasswordAuthenticationFilter::class.java,
        )
        return http.build()
    }
}
