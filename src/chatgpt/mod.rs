//! ChatGPT plan access is local-only and separate from both the demo identity and paid voice.
mod inference;
#[cfg(test)]
mod tests;
pub use inference::Failure;

use crate::*;
use axum::{
    extract::{Extension, Query},
    http::{HeaderMap, header},
    response::Redirect,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header, jwk::JwkSet};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs, io::Write, path::PathBuf, time::Instant};
use tokio::sync::Mutex;

const AUTH: &str = "https://auth.openai.com";

const RESOURCE: &str = "https://api.openai.com/v1";
const DIRECT: &str = "chatgpt.tokens.use.direct";
const SIGN_IN: Error = Error(
    StatusCode::UNAUTHORIZED,
    "Reconnect your original ChatGPT account and enable plan usage.",
);
const STORAGE: Error = Error(
    StatusCode::SERVICE_UNAVAILABLE,
    "Unable to access protected ChatGPT storage. Check your home directory permissions and other running instances.",
);
const BAD_CALLBACK: Error = Error(
    StatusCode::BAD_REQUEST,
    "Sign-in expired or could not be verified. Return to Practice and try again.",
);

pub struct Client {
    http: reqwest::Client,
    callback: String,
    root: Option<PathBuf>,
    pending: Mutex<HashMap<String, Attempt>>,
    #[cfg(test)]
    api: String,
    #[cfg(test)]
    auth_root: String,
}
struct Attempt {
    owner: Uuid,
    account: Option<Uuid>,
    verifier: String,
    nonce: String,
    browser: String,
    authorize: Option<String>,
    origin: String,
    created: Instant,
}
#[derive(Deserialize, Serialize)]
struct Account {
    id: Uuid,
    client_id: String,
    sub: String,
    label: String,
    credentials: Option<Credentials>,
}
#[derive(Deserialize, Serialize)]
struct Credentials {
    access: String,
    refresh: String,
    hint: String,
    expires: i64,
    enabled: bool,
}
#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: i64,
    scope: Option<String>,
}
#[derive(Deserialize)]
struct Identity {
    sub: String,
    nonce: String,
    email: Option<String>,
    name: Option<String>,
}
#[derive(Serialize, Deserialize, Default)]
struct Profile {
    selected: Option<Uuid>,
    accounts: Vec<Account>,
}

// Atomic replacement and an exclusive per-owner lock keep rotating refresh tokens consistent
// across server processes. No credentials belong in the project, browser or interview rows.
struct Store {
    _lock: fs::File,
    path: PathBuf,
    profile: Profile,
}
fn private_file(path: &std::path::Path, new: bool) -> std::io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
        .read(true)
        .write(true)
        .create(true)
        .create_new(new)
        .open(path)
}
impl Store {
    fn save(&self) -> Result<(), Error> {
        let tmp = self.path.with_extension(Uuid::new_v4().to_string());
        let mut f = private_file(&tmp, true).map_err(|_| STORAGE)?;
        let result = (|| -> std::io::Result<()> {
            f.write_all(&serde_json::to_vec(&self.profile)?)?;
            f.sync_all()?;
            fs::rename(&tmp, &self.path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result.map_err(|_| STORAGE)
    }
    fn account(&mut self, id: Uuid) -> Result<&mut Account, Error> {
        self.profile
            .accounts
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or(SIGN_IN)
    }
}
fn random() -> String {
    B64.encode(rand::random::<[u8; 32]>())
}
fn enabled(scope: &str) -> bool {
    scope.split_whitespace().any(|s| s == DIRECT)
}
impl Client {
    pub fn new(port: u16) -> anyhow::Result<Self> {
        Ok(Self {
            http: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(8))
                .timeout(Duration::from_secs(60))
                .build()?,
            callback: format!("http://127.0.0.1:{port}/auth/callback"),
            root: std::env::home_dir().map(|p| p.join(".roundstride")),
            pending: Mutex::default(),
            #[cfg(test)]
            api: RESOURCE.into(),
            #[cfg(test)]
            auth_root: AUTH.into(),
        })
    }
    fn auth_url(&self, path: &str) -> String {
        #[cfg(test)]
        let root = &self.auth_root;
        #[cfg(not(test))]
        let root = AUTH;
        format!("{root}/{path}")
    }
    fn directory(&self) -> Result<&std::path::Path, Error> {
        let root = self.root.as_deref().ok_or(STORAGE)?;
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        if let Err(e) = builder.create(root)
            && e.kind() != std::io::ErrorKind::AlreadyExists
        {
            return Err(STORAGE);
        }
        let meta = fs::symlink_metadata(root).map_err(|_| STORAGE)?;
        if !meta.is_dir() {
            return Err(STORAGE);
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if meta.permissions().mode() & 0o077 != 0 {
                return Err(STORAGE);
            }
        }
        Ok(root)
    }
    fn host(&self) -> Result<String, Error> {
        let path = self.directory()?.join("host");
        match private_file(&path, true) {
            Ok(mut f) => {
                let id = Uuid::new_v4().urn().to_string();
                f.write_all(id.as_bytes()).map_err(|_| STORAGE)?;
                Ok(id)
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let id = fs::read_to_string(path).map_err(|_| STORAGE)?;
                // Normalize an existing installation UUID without changing its identity.
                Ok(Uuid::parse_str(&id).map_err(|_| STORAGE)?.urn().to_string())
            }
            _ => Err(STORAGE),
        }
    }
    async fn store(&self, owner: Uuid) -> Result<Store, Error> {
        let path = self.directory()?.join(format!("{owner}.json"));
        let lock = private_file(&path.with_extension("lock"), false).map_err(|_| STORAGE)?;
        let limit = Instant::now() + Duration::from_secs(20);
        loop {
            match lock.try_lock() {
                Ok(()) => break,
                Err(std::fs::TryLockError::WouldBlock) if Instant::now() < limit => {
                    tokio::time::sleep(Duration::from_millis(75)).await
                }
                _ => return Err(STORAGE),
            }
        }
        let profile = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| STORAGE)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Profile::default(),
            _ => return Err(STORAGE),
        };
        Ok(Store {
            _lock: lock,
            path,
            profile,
        })
    }
    pub async fn check(&self, owner: Uuid, id: Uuid) -> Result<(), Error> {
        let mut store = self.store(owner).await?;
        store
            .account(id)?
            .credentials
            .as_ref()
            .filter(|c| c.enabled)
            .ok_or(SIGN_IN)?;
        Ok(())
    }
    async fn access(&self, owner: Uuid, id: Uuid) -> Result<String, Failure> {
        let mut store = self.store(owner).await.map_err(|_| Failure::Unavailable)?;
        let account = store.account(id).map_err(|_| Failure::Reconnect)?;
        let cred = account
            .credentials
            .as_mut()
            .filter(|c| c.enabled)
            .ok_or(Failure::Reconnect)?;
        if cred.refresh.is_empty() {
            return if cred.expires > Utc::now().timestamp() {
                Ok(cred.access.clone())
            } else {
                Err(Failure::Reconnect)
            };
        }
        if cred.expires > Utc::now().timestamp() + 90 {
            return Ok(cred.access.clone());
        }
        let response = self
            .http
            .post(self.auth_url("api/accounts/oauth/token"))
            .timeout(Duration::from_secs(15))
            .form(&[
                ("grant_type", "refresh_token"),
                ("client_id", account.client_id.as_str()),
                ("refresh_token", &cred.refresh),
                ("resource", RESOURCE),
            ])
            .send()
            .await?;
        if !response.status().is_success() {
            let body: Value = response.json().await?;
            let code = body["error"]["code"]
                .as_str()
                .or(body["error"].as_str())
                .unwrap_or("");
            if matches!(
                code,
                "invalid_grant"
                    | "invalid_refresh_token"
                    | "token_expired"
                    | "refresh_token_expired"
                    | "refresh_token_invalidated"
                    | "refresh_token_reused"
            ) {
                account.credentials = None;
                store.save().map_err(|_| Failure::Unavailable)?;
                return Err(Failure::Reconnect);
            }
            return Err(Failure::Unavailable);
        }
        let tokens: Tokens = response.json().await?;
        cred.access = tokens.access_token;
        if let Some(refresh) = tokens.refresh_token {
            cred.refresh = refresh
        }
        if let Some(scope) = tokens.scope {
            cred.enabled = enabled(&scope)
        }
        cred.expires = Utc::now().timestamp() + tokens.expires_in;
        let access = cred.enabled.then(|| cred.access.clone());
        store.save().map_err(|_| Failure::Unavailable)?;
        access.ok_or(Failure::Reconnect)
    }
    async fn exchange(
        &self,
        a: &Attempt,
        client_id: &str,
        code: &str,
    ) -> Result<(Identity, Credentials), Error> {
        let tokens: Tokens = self
            .http
            .post(self.auth_url("api/accounts/oauth/token"))
            .form(&[
                ("grant_type", "authorization_code"),
                ("client_id", client_id),
                ("code", code),
                ("code_verifier", &a.verifier),
                ("redirect_uri", &self.callback),
                ("resource", RESOURCE),
            ])
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|_| BAD_CALLBACK)?
            .json()
            .await
            .map_err(|_| BAD_CALLBACK)?;
        let hint = tokens.id_token.ok_or(BAD_CALLBACK)?;
        let keys: JwkSet = self
            .http
            .get(self.auth_url(".well-known/jwks.json"))
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|_| UNAVAILABLE)?
            .json()
            .await
            .map_err(|_| UNAVAILABLE)?;
        let identity = verify(&keys, &hint, client_id, &a.nonce)?;
        Ok((
            identity,
            Credentials {
                access: tokens.access_token,
                refresh: tokens.refresh_token.unwrap_or_default(),
                hint,
                expires: Utc::now().timestamp() + tokens.expires_in,
                enabled: enabled(tokens.scope.as_deref().unwrap_or_default()),
            },
        ))
    }
}
fn verify(keys: &JwkSet, token: &str, client_id: &str, nonce: &str) -> Result<Identity, Error> {
    let kid = decode_header(token)
        .map_err(|_| BAD_CALLBACK)?
        .kid
        .ok_or(BAD_CALLBACK)?;
    let key =
        DecodingKey::from_jwk(keys.find(&kid).ok_or(BAD_CALLBACK)?).map_err(|_| BAD_CALLBACK)?;
    let mut validation = Validation::new(Algorithm::RS256);
    validation.set_issuer(&[AUTH]);
    validation.set_audience(&[client_id]);
    validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
    let claims = decode::<Identity>(token, &key, &validation)
        .map_err(|_| BAD_CALLBACK)?
        .claims;
    if claims.nonce != nonce || claims.sub.is_empty() {
        return Err(BAD_CALLBACK);
    }
    Ok(claims)
}
#[derive(Deserialize)]
pub struct Choice {
    account: Option<Uuid>,
}
pub async fn accounts(State(app): State<App>, Extension(owner): Extension<Uuid>) -> Api {
    let client = app.plan()?;
    if !client
        .root
        .as_ref()
        .is_some_and(|root| root.join(format!("{owner}.json")).is_file())
    {
        return Ok(Json(json!({"selected":null,"accounts":[]})));
    }
    let profile = client.store(owner).await?.profile;
    let rows:Vec<_>=profile.accounts.iter().map(|a|json!({"id":a.id,"label":a.label,
        "connected":a.credentials.is_some(),"enabled":a.credentials.as_ref().is_some_and(|c|c.enabled)})).collect();
    Ok(Json(json!({"selected":profile.selected,"accounts":rows})))
}
pub async fn connect(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    headers: HeaderMap,
    Json(choice): Json<Choice>,
) -> Result<Response, Error> {
    let client = app.plan()?;
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|s| s.to_str().ok())
        .ok_or(BAD_CALLBACK)?;
    let port = origin
        .strip_prefix("http://127.0.0.1:")
        .and_then(|p| p.parse::<u16>().ok())
        .ok_or(Error(
            StatusCode::BAD_REQUEST,
            "Open Roundstride at http://127.0.0.1 with the local server port to connect.",
        ))?;
    let mut store = client.store(owner).await?;
    let existing = choice.account.map(|id| store.account(id)).transpose()?;
    let mut attempt = Attempt {
        authorize: None,
        owner,
        account: choice.account,
        verifier: random(),
        nonce: random(),
        browser: random(),
        origin: format!("http://127.0.0.1:{port}"),
        created: Instant::now(),
    };
    let state = random();
    let mut url = reqwest::Url::parse(&format!("{AUTH}/api/accounts/authorize")).unwrap();
    url.query_pairs_mut().extend_pairs([
        (
            "client_id",
            existing
                .as_ref()
                .map_or("dynamic_agent_client", |a| a.client_id.as_str()),
        ),
        ("ext_agent_host_id", &client.host()?),
        ("response_type", "code"),
        ("redirect_uri", &client.callback),
        ("resource", RESOURCE),
        (
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        ),
        ("state", &state),
        ("nonce", &attempt.nonce),
        ("code_challenge_method", "S256"),
        (
            "code_challenge",
            &B64.encode(Sha256::digest(attempt.verifier.as_bytes())),
        ),
    ]);
    if let Some(a) = existing {
        if let Some(c) = &a.credentials {
            url.query_pairs_mut().append_pair("id_token_hint", &c.hint);
            if !c.enabled {
                url.query_pairs_mut().append_pair("prompt", "consent");
            }
        }
    } else {
        url.query_pairs_mut()
            .append_pair("agent_name_hint", "Roundstride");
    }
    let cookie = format!(
        "rs_login={}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600",
        attempt.browser
    );
    let mut pending = client.pending.lock().await;
    pending.retain(|_, v| v.created.elapsed().as_secs() < 600 && v.owner != owner);
    // Send a returning user's ID token hint only in the authorization redirect.
    // The JavaScript client receives a loopback URL without any credentials.
    attempt.authorize = Some(url.into());
    pending.insert(state, attempt);
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(json!({"url":client.callback.replace("/auth/callback","/auth/start")})),
    )
        .into_response())
}
fn same_browser(headers: &HeaderMap, attempt: &Attempt) -> bool {
    let cookie = format!("rs_login={}", attempt.browser);
    attempt.created.elapsed().as_secs() < 600
        && headers
            .get(header::COOKIE)
            .and_then(|s| s.to_str().ok())
            .is_some_and(|v| v.split(';').any(|c| c.trim() == cookie))
}

pub async fn authorize(State(app): State<App>, headers: HeaderMap) -> Result<Response, Error> {
    let mut pending = app.plan()?.pending.lock().await;
    let url = pending
        .values_mut()
        .find(|a| same_browser(&headers, a))
        .and_then(|a| a.authorize.take())
        .ok_or(BAD_CALLBACK)?;
    Ok((
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        Redirect::to(&url),
    )
        .into_response())
}
#[derive(Deserialize)]
pub struct Callback {
    state: String,
    code: Option<String>,
    client_id: Option<String>,
    error: Option<String>,
    iss: Option<String>,
}
pub async fn callback(
    State(app): State<App>,
    headers: HeaderMap,
    Query(q): Query<Callback>,
) -> Result<Response, Error> {
    let client = app.plan()?;
    let attempt = client
        .pending
        .lock()
        .await
        .remove(&q.state)
        .ok_or(BAD_CALLBACK)?;
    if !same_browser(&headers, &attempt)
        || attempt.authorize.is_some()
        || q.iss.is_some_and(|s| s != AUTH)
    {
        return Err(BAD_CALLBACK);
    }
    let finish = |result: &str| {
        (
            [
                (header::CACHE_CONTROL, "no-store"),
                (header::REFERRER_POLICY, "no-referrer"),
                (
                    header::SET_COOKIE,
                    "rs_login=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0",
                ),
            ],
            Redirect::to(&format!("{}/?chatgpt={result}", attempt.origin)),
        )
            .into_response()
    };
    if q.error.is_some() {
        return Ok(finish("cancelled"));
    }
    let mut store = client.store(attempt.owner).await?;
    let client_id = if let Some(id) = attempt.account {
        let registered = store.account(id)?.client_id.clone();
        if q.client_id.is_some_and(|v| v != registered) {
            return Err(BAD_CALLBACK);
        }
        registered
    } else {
        q.client_id
            .filter(|id| !id.is_empty() && id != "dynamic_agent_client")
            .ok_or(BAD_CALLBACK)?
    };
    let Ok((identity, credentials)) = client
        .exchange(&attempt, &client_id, &q.code.ok_or(BAD_CALLBACK)?)
        .await
    else {
        return Ok(finish("failed"));
    };
    let id = attempt
        .account
        .or_else(|| {
            store
                .profile
                .accounts
                .iter()
                .find(|a| a.client_id == client_id)
                .map(|a| a.id)
        })
        .unwrap_or_else(Uuid::new_v4);
    if let Ok(saved) = store.account(id)
        && saved.sub != identity.sub
    {
        return Err(BAD_CALLBACK);
    }
    let label = identity
        .email
        .or(identity.name)
        .unwrap_or_else(|| "ChatGPT".to_owned());
    store.profile.accounts.retain(|a| a.id != id);
    store.profile.accounts.push(Account {
        id,
        client_id,
        sub: identity.sub,
        label,
        credentials: Some(credentials),
    });
    store.profile.selected = Some(id);
    store.save()?;
    Ok(finish("connected"))
}
pub async fn disconnect(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Json(choice): Json<Choice>,
) -> Api {
    let client = app.plan()?;
    client.pending.lock().await.retain(|_, a| a.owner != owner);
    let mut store = client.store(owner).await?;
    let account = store.account(choice.account.ok_or(SIGN_IN)?)?;
    let mut revoked = false;
    if let Some(c) = account.credentials.take() {
        for n in 0..3 {
            let result = client
                .http
                .post(client.auth_url("api/accounts/oauth/revoke"))
                .timeout(Duration::from_secs(6))
                .form(&[
                    ("client_id", account.client_id.as_str()),
                    ("token", &c.refresh),
                    ("token_type_hint", "refresh_token"),
                ])
                .send()
                .await;
            if let Ok(r) = result
                && !r.status().is_server_error()
            {
                revoked = r.status().is_success();
                break;
            }
            tokio::time::sleep(Duration::from_millis(200 << n)).await;
        }
    }
    store.save()?;
    Ok(Json(json!({"revoked":revoked})))
}
