mod chatgpt;
mod problems;
mod reports;
mod runner;
mod sessions;
mod turns;
mod voice;
use axum::{
    Json, Router,
    extract::{Request, State},
    http::StatusCode,
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{env, sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use tower_http::services::ServeDir;
use uuid::Uuid;

type App = Arc<Services>;
struct Services {
    local: bool,
    chatgpt: Option<chatgpt::Client>,
    db: PgPool,
    auth: Option<(String, String)>,
    ai: Option<String>,
    judge: Option<runner::Judge>,
    http: reqwest::Client,
    slots: Semaphore,
    cases: problems::Cases,
    calls: voice::Calls,
}

impl Services {
    fn default_mode(&self) -> &'static str {
        if self.ai.is_some() {
            "voice"
        } else {
            "practice"
        }
    }
    fn plan(&self) -> Result<&chatgpt::Client, Error> {
        self.chatgpt.as_ref().ok_or(Error(
            StatusCode::NOT_FOUND,
            "ChatGPT connections are local only.",
        ))
    }
}
#[derive(Debug)]
struct Error(StatusCode, &'static str);
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
impl From<sqlx::Error> for Error {
    fn from(err: sqlx::Error) -> Self {
        match err {
            sqlx::Error::RowNotFound => Self(StatusCode::NOT_FOUND, "Interview unavailable."),
            sqlx::Error::Database(e) if e.is_unique_violation() => {
                Self(StatusCode::CONFLICT, "Refresh to see the latest session.")
            }
            _ => {
                eprintln!("Database operation failed");
                UNAVAILABLE
            }
        }
    }
}
const UNAVAILABLE: Error = Error(
    StatusCode::SERVICE_UNAVAILABLE,
    "Service unavailable. Try again shortly.",
);
const UNAUTHORIZED: Error = Error(StatusCode::UNAUTHORIZED, "Please sign in with Google.");
type Api = Result<Json<Value>, Error>;

async fn auth(State(app): State<App>, mut request: Request, next: Next) -> Result<Response, Error> {
    if app.local {
        // Only serve local credentials and owner data through loopback origins.
        let host = request
            .headers()
            .get("host")
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.parse::<axum::http::uri::Authority>().ok());
        if !host.is_some_and(|h| matches!(h.host(), "127.0.0.1" | "localhost"))
            || request
                .headers()
                .get("sec-fetch-site")
                .is_some_and(|v| v == "cross-site")
        {
            return Err(Error(
                StatusCode::FORBIDDEN,
                "Open the local app on loopback.",
            ));
        }
    }
    let bearer = request
        .headers()
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
        .ok_or(UNAUTHORIZED)?;
    let owner: Uuid = if let Some((url, key)) = &app.auth {
        let response = app
            .http
            .get(format!("{url}/auth/v1/user"))
            .bearer_auth(bearer)
            .header("apikey", key)
            .send()
            .await
            .map_err(|_| UNAVAILABLE)?;
        if !response.status().is_success() {
            return Err(UNAUTHORIZED);
        }
        let profile: Value = response.json().await.map_err(|_| UNAVAILABLE)?;
        if profile["app_metadata"]["provider"] != "google" {
            return Err(UNAUTHORIZED);
        }
        profile["id"]
            .as_str()
            .ok_or(UNAUTHORIZED)?
            .parse()
            .map_err(|_| UNAUTHORIZED)?
    } else {
        bearer
            .strip_prefix("demo-")
            .ok_or(UNAUTHORIZED)?
            .parse()
            .map_err(|_| UNAUTHORIZED)?
    };
    request.extensions_mut().insert(owner);
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert("cache-control", "private, no-store".parse().unwrap());
    Ok(response)
}
async fn config(State(app): State<App>) -> Json<Value> {
    Json(json!({"local":app.local,"supabase":app.auth,"voice":app.ai.is_some()}))
}
fn routes(app: App) -> Router {
    use sessions::*;
    let mut protected = Router::new()
        .route("/me", get(me))
        .route("/interviews", get(history).post(prepare))
        .route("/interviews/{id}", get(show))
        .route("/interviews/{id}/voice", post(voice::connect))
        .route("/interviews/{id}/presence", post(voice::presence))
        .route("/interviews/{id}/start", post(start))
        .route("/interviews/{id}/draft", put(save))
        .route("/interviews/{id}/runs", post(submit))
        .route("/interviews/{id}/runs/{run}", get(result))
        .route("/interviews/{id}/discuss", post(discuss))
        .route("/interviews/{id}/finish", post(finish))
        .route("/interviews/{id}/report", get(show));
    let mut router = Router::new();
    if app.local {
        protected = protected
            .route("/interviews/{id}/turns", post(turns::send))
            .route("/interviews/{id}/report/retry", post(reports::retry))
            .route("/chatgpt/connect", post(chatgpt::connect))
            .route("/chatgpt/accounts", get(chatgpt::accounts))
            .route("/chatgpt/disconnect", post(chatgpt::disconnect));
        router = router
            .route("/auth/start", get(chatgpt::authorize))
            .route("/auth/callback", get(chatgpt::callback));
    }
    let protected = protected.layer(middleware::from_fn_with_state(app.clone(), auth));
    router
        .nest("/api/v1", protected.route("/config", get(config)))
        .fallback_service(ServeDir::new("web/dist"))
        .with_state(app)
}
fn option(key: &str) -> Option<String> {
    env::var(key).ok().filter(|s| !s.is_empty())
}
fn required(key: &str) -> String {
    option(key).unwrap_or_else(|| panic!("Set {key} first"))
}
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    let local = match required("PREP_MODE").as_str() {
        "local" => true,
        "hosted" => false,
        _ => anyhow::bail!("Choose local or hosted"),
    };
    let auth = (!local).then(|| {
        (
            required("SUPABASE_URL"),
            required("SUPABASE_PUBLISHABLE_KEY"),
        )
    });
    let ai = if local {
        (option("LIVE_VOICE").as_deref() == Some("true")).then(|| required("OPENAI_API_KEY"))
    } else {
        Some(required("OPENAI_API_KEY"))
    };
    let judge = (!local).then(|| runner::Judge {
        url: required("JUDGE0_URL"),
        token: required("JUDGE0_TOKEN"),
        ids: ["CPP", "PYTHON", "JAVA", "KOTLIN"].map(|key| {
            required(&format!("JUDGE0_{key}"))
                .parse()
                .expect("numeric language id")
        }),
    });
    let path = if local {
        "content/development-cases.json".to_owned()
    } else {
        required("GRADING_CASES")
    };
    let cases: problems::Cases = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    for p in problems::POOL.iter() {
        anyhow::ensure!(
            cases.get(&p.id).is_some_and(|list| !list.is_empty()),
            "Missing checks for {}",
            p.id
        )
    }
    let db = PgPool::connect(&required("DATABASE_URL")).await?;
    // The default "$user",public path changes when the prep schema first
    // appears for a database role also named prep. Pin the migration ledger.
    let mut migration = db.acquire().await?;
    sqlx::query("SET search_path TO public")
        .execute(&mut *migration)
        .await?;
    sqlx::migrate!().run(&mut *migration).await?;
    drop(migration);
    let addr = format!("127.0.0.1:{}", option("PORT").unwrap_or("8080".into()));
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    let app = Arc::new(Services {
        chatgpt: if local {
            Some(chatgpt::Client::new(listener.local_addr()?.port())?)
        } else {
            None
        },
        db,
        local,
        auth,
        ai,
        judge,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(25))
            .build()?,
        slots: Semaphore::new(2),
        cases,
        calls: Default::default(),
    });
    tokio::spawn(reports::worker(app.clone()));
    println!("Roundstride listening at http://{addr}");
    axum::serve(listener, routes(app)).await?;
    Ok(())
}
