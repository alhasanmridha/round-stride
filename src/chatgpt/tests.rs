use super::*;
use axum::Form;
use jsonwebtoken::{EncodingKey, Header, encode};
use rsa::{RsaPrivateKey, pkcs1::EncodeRsaPrivateKey, rand_core::OsRng, traits::PublicKeyParts};
use std::sync::atomic::{AtomicUsize, Ordering};
use tokio::net::TcpListener;

// All endpoint overrides are compiled only into tests. No personal account,
// OpenAI credentials, production cases, or external model requests.
struct Provider {
    key: RsaPrivateKey,
    calls: AtomicUsize,
    refreshes: AtomicUsize,
}
impl Provider {
    fn jwks(&self) -> Value {
        json!({"keys":[{"kty":"RSA","kid":"local","alg":"RS256","use":"sig",
            "n":B64.encode(self.key.n().to_bytes_be()),"e":B64.encode(self.key.e().to_bytes_be())}]})
    }
    fn sign(&self, nonce: &str) -> String {
        let header = Header {
            kid: Some("local".into()),
            ..Header::new(Algorithm::RS256)
        };
        let claims = json!({"iss":AUTH,"sub":"demo","aud":"client","exp":Utc::now().timestamp()+600,"nonce":nonce});
        encode(
            &header,
            &claims,
            &EncodingKey::from_rsa_der(self.key.to_pkcs1_der().unwrap().as_bytes()),
        )
        .unwrap()
    }
}
async fn token(
    State(p): State<Arc<Provider>>,
    Form(form): Form<HashMap<String, String>>,
) -> Json<Value> {
    assert_eq!(form["resource"], RESOURCE);
    assert_eq!(form["client_id"], "client");
    if form["grant_type"] == "refresh_token" {
        assert_eq!(form["refresh_token"], "renew");
        p.refreshes.fetch_add(1, Ordering::SeqCst);
        return Json(json!({"access_token":"fresh","refresh_token":"rotated","expires_in":3600}));
    }
    let (nonce, challenge) = form["code"].split_once('.').unwrap();
    assert_eq!(
        B64.encode(Sha256::digest(form["code_verifier"].as_bytes())),
        challenge
    );
    Json(
        json!({"access_token":"initial","refresh_token":"renew","expires_in":1,"scope":DIRECT,"id_token":p.sign(nonce)}),
    )
}

async fn infer(
    State(p): State<Arc<Provider>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> String {
    assert_eq!(headers[header::AUTHORIZATION], "Bearer fresh");
    assert_eq!(body["model"], "interviewer");
    assert_eq!(body["stream"], true);
    assert_eq!(body["store"], false);
    assert!(body["input"].is_array());
    let n = p.calls.fetch_add(1, Ordering::SeqCst);
    if n == 2 || n == 3 {
        return "data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}}\n\n".into();
    }
    let reply = if n < 2 {
        "What is the time complexity?".to_string()
    } else {
        assert!(body["instructions"].as_str().unwrap().contains("ratings"));
        let rows:Vec<_>=["Problem solving","Communication","Code quality","Complexity analysis","Testing"].iter()
            .map(|name|json!({"category":name,"score":7,"feedback":"Explain the invariant in more detail."})).collect();
        json!({"ratings":rows}).to_string()
    };
    format!(
        "data: {}\n\ndata: {{\"type\":\"response.completed\"}}\n\n",
        json!({"type":"response.output_text.delta","delta":reply})
    )
}

#[tokio::test]
#[ignore = "uses a migrated disposable TEST_DATABASE_URL and loopback sockets"]
async fn local_plan_journey() -> anyhow::Result<()> {
    let db = PgPool::connect(&required("TEST_DATABASE_URL")).await?;
    let provider = Arc::new(Provider {
        key: RsaPrivateKey::new(&mut OsRng, 2048)?,
        calls: AtomicUsize::new(0),
        refreshes: AtomicUsize::new(0),
    });
    let keys: JwkSet = serde_json::from_value(provider.jwks())?;
    assert!(verify(&keys, &provider.sign("x"), "client", "y").is_err());
    assert!(verify(&keys, &provider.sign("x"), "other", "x").is_err());
    assert!(!enabled("openid profile email"));
    let mock=Router::new()
        .route("/api/accounts/oauth/token",post(token))
        .route("/.well-known/jwks.json",get(|State(p):State<Arc<Provider>>|async move {Json(p.jwks())}))
        .route("/models",get(||async{Json(json!({"models":[{"slug":"hidden"},{"visibility":"list","slug":"interviewer"}]}))}))
        .route("/responses",post(infer))
        .route("/api/accounts/oauth/revoke",post(||async{StatusCode::OK}))
        .with_state(provider.clone());
    let provider_listener = TcpListener::bind("127.0.0.1:0").await?;
    let root = format!("http://{}", provider_listener.local_addr()?);
    tokio::spawn(async move { axum::serve(provider_listener, mock).await.unwrap() });
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let origin = format!("http://{}", listener.local_addr()?);
    let owner = Uuid::new_v4();
    let mut client = Client::new(listener.local_addr()?.port())?;
    let dir = std::env::temp_dir().join(format!("roundstride-{owner}"));
    client.root = Some(dir.clone());
    client.api = root.clone();
    client.auth_root = root;
    let cases = problems::POOL
        .iter()
        .map(|p| (p.id.clone(), vec![]))
        .collect();
    let app = Arc::new(Services {
        local: true,
        chatgpt: Some(client),
        db: db.clone(),
        auth: None,
        ai: Some("unused".into()),
        judge: None,
        http: reqwest::Client::new(),
        slots: Semaphore::new(1),
        cases,
        calls: Default::default(),
    });
    let router = routes(app.clone());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let http = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let auth = format!("demo-{owner}");
    let api = |path: &str| format!("{origin}/api/v1/{path}");
    let post = |path: &str, body: Value| {
        http.post(api(path))
            .header("Origin", &origin)
            .bearer_auth(&auth)
            .json(&body)
            .send()
    };
    let get = |path: &str| http.get(api(path)).bearer_auth(&auth).send();
    // A denied sign-in must leave no account behind.
    let denied = post("chatgpt/connect", json!({})).await?;
    let cookie = denied.headers()[header::SET_COOKIE]
        .to_str()?
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    let body = denied.json::<Value>().await?;
    let redirect = http
        .get(body["url"].as_str().unwrap())
        .header("cookie", &cookie)
        .send()
        .await?;
    let url = reqwest::Url::parse(redirect.headers()["location"].to_str()?)?;
    let q: HashMap<_, _> = url.query_pairs().collect();
    let r = http
        .get(q["redirect_uri"].as_ref())
        .header("cookie", cookie)
        .query(&[("state", q["state"].as_ref()), ("error", "access_denied")])
        .send()
        .await?;
    assert!(
        r.headers()["location"]
            .to_str()?
            .ends_with("?chatgpt=cancelled")
    );
    assert_eq!(
        get("chatgpt/accounts").await?.json::<Value>().await?["accounts"],
        json!([])
    );
    let r = post("chatgpt/connect", json!({}))
        .await?
        .error_for_status()?;
    let cookie = r.headers()[header::SET_COOKIE]
        .to_str()?
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    let body = r.json::<Value>().await?;
    let start = body["url"].as_str().unwrap();
    assert_eq!(http.get(start).send().await?.status(), 400);
    let redirect = http.get(start).header("cookie", &cookie).send().await?;
    let url = reqwest::Url::parse(redirect.headers()["location"].to_str()?)?;
    assert_eq!(
        http.get(start)
            .header("cookie", &cookie)
            .send()
            .await?
            .status(),
        400
    );
    let q: HashMap<_, _> = url.query_pairs().collect();
    assert_eq!(q["client_id"], "dynamic_agent_client");
    assert!(q["ext_agent_host_id"].starts_with("urn:uuid:"));
    assert_eq!(q["ext_agent_host_id"], app.plan().unwrap().host().unwrap());
    let code = format!("{}.{}", q["nonce"], q["code_challenge"]);
    let callback = || {
        http.get(q["redirect_uri"].as_ref())
            .header("cookie", &cookie)
            .query(&[
                ("code", code.as_str()),
                ("state", &q["state"]),
                ("client_id", "client"),
            ])
            .send()
    };
    let r = callback().await?;
    assert!(
        r.headers()["location"]
            .to_str()?
            .ends_with("?chatgpt=connected")
    );
    assert_eq!(callback().await?.status(), 400);
    let profiles = get("chatgpt/accounts").await?.json::<Value>().await?;
    assert!(!profiles.to_string().contains("renew"));
    let id = profiles["selected"].as_str().unwrap();
    let plan = app.plan().unwrap();
    let account = Uuid::parse_str(id)?;
    assert!(plan.check(Uuid::new_v4(), account).await.is_err());
    {
        let mut store = plan.store(owner).await.unwrap();
        store
            .account(account)
            .unwrap()
            .credentials
            .as_mut()
            .unwrap()
            .enabled = false;
        store.save().unwrap();
    }
    assert_eq!(plan.access(owner, account).await, Err(Failure::Reconnect));
    {
        let mut store = plan.store(owner).await.unwrap();
        store
            .account(account)
            .unwrap()
            .credentials
            .as_mut()
            .unwrap()
            .enabled = true;
        store.save().unwrap();
    }
    let (a, b) = tokio::join!(plan.access(owner, account), plan.access(owner, account));
    assert_eq!(a.unwrap(), "fresh");
    assert_eq!(b.unwrap(), "fresh");
    assert_eq!(provider.refreshes.load(Ordering::SeqCst), 1);

    let mut options = json!({"mode":"chatgpt","minutes":45,"language":"cpp","account":id});
    let row = post("interviews", options.clone())
        .await?
        .error_for_status()?
        .json::<Value>()
        .await?;
    let interview = Uuid::parse_str(row["id"].as_str().unwrap())?;
    let path = |suffix: &str| format!("interviews/{interview}/{suffix}");
    let control = post(&path("voice"), json!({}))
        .await?
        .json::<Value>()
        .await?;
    options["controller"] = control["controller"].clone();
    let session = post(&path("start"), options)
        .await?
        .error_for_status()?
        .json::<Value>()
        .await?;
    assert_eq!(session["mode"], "chatgpt");
    let turn = |message: Value| json!({"request_id":Uuid::new_v4(),"revision":0,"controller":control["controller"],"message":message});
    let send = |v: Value| post(&path("turns"), v);
    assert!(send(turn(Value::Null)).await?.json::<Value>().await?["skipped"] == true);
    let ask = turn(json!("I would sort the input."));
    let first = send(ask.clone())
        .await?
        .error_for_status()?
        .json::<Value>()
        .await?;
    assert!(first["reply"].as_str().unwrap().contains("complexity"));
    assert_eq!(send(ask).await?.status(), 409);
    sqlx::query("UPDATE prep.interviews SET edited_at=now()-interval '110 seconds',last_reply=now()-interval '110 seconds' WHERE id=$1").bind(interview).execute(&db).await?;
    assert!(send(turn(Value::Null)).await?.json::<Value>().await?["reply"].is_string());
    assert_eq!(
        send(turn(json!("Can we discuss space?"))).await?.status(),
        429
    );
    assert_eq!(send(turn(json!("Another message"))).await?.status(), 429);
    let edit = json!({"controller":control["controller"],"source":"int main(){}","revision":0});
    // Reserve only this row so the development worker cannot race the mock.
    sqlx::query("UPDATE prep.interviews SET lease_until=now()+interval '2 minutes' WHERE id=$1")
        .bind(interview)
        .execute(&db)
        .await?;
    post(&path("finish"), edit).await?.error_for_status()?;
    let job = sqlx::query_as("SELECT * FROM prep.interviews WHERE id=$1 AND state='scoring'")
        .bind(interview)
        .fetch_one(&db)
        .await?;
    reports::grade(&app, job).await?;
    let report = get(&path("report")).await?.json::<Value>().await?;
    assert_eq!(report["feedback"], "retryable");
    assert!(report["turns"].is_null() && report.get("notes").is_none());
    assert_eq!(provider.calls.load(Ordering::SeqCst), 3);
    let retry = |account: &str| post(&path("report/retry"), json!({"account":account}));
    assert_eq!(retry(&Uuid::new_v4().to_string()).await?.status(), 409);
    sqlx::query("UPDATE prep.interviews SET lease_until=now()-interval '1 second' WHERE id=$1")
        .bind(interview)
        .execute(&db)
        .await?;
    assert_eq!(retry(id).await?.status(), 429);
    let next = get(&path("report")).await?.json::<Value>().await?;
    assert_eq!(report["retry_until"], next["retry_until"]);
    let (a, b) = tokio::join!(retry(id), retry(id));
    let (a, b) = (a?, b?);
    let (ok, stale) = if a.status() == 200 { (a, b) } else { (b, a) };
    assert_eq!(stale.status(), 409);
    let final_report = ok.json::<Value>().await?;
    assert_eq!(final_report["feedback"], "ready");
    assert_eq!(final_report["report"]["checks"], report["report"]["checks"]);
    assert_eq!(provider.calls.load(Ordering::SeqCst), 5);
    let notes: String = sqlx::query_scalar("SELECT notes FROM prep.interviews WHERE id=$1")
        .bind(interview)
        .fetch_one(&db)
        .await?;
    assert!(notes.is_empty());
    sqlx::query("UPDATE prep.interviews SET retry_until=now(),notes='temporary',charge_week=date_trunc('week',now() at time zone 'UTC')::date WHERE id=$1").bind(interview).execute(&db).await?;
    assert_eq!(retry(id).await?.status(), 409);
    reports::expire_notes(&app, Some(interview)).await?;
    let notes: String = sqlx::query_scalar("SELECT notes FROM prep.interviews WHERE id=$1")
        .bind(interview)
        .fetch_one(&db)
        .await?;
    assert!(notes.is_empty());
    assert_eq!(get("me").await?.json::<Value>().await?["eligible"], true);
    let hosted = Arc::new(Services {
        local: false,
        chatgpt: None,
        db: db.clone(),
        auth: None,
        ai: Some("unused".into()),
        judge: None,
        http: reqwest::Client::new(),
        slots: Semaphore::new(1),
        cases: Default::default(),
        calls: Default::default(),
    });
    let me = sessions::me(State(hosted.clone()), Extension(owner))
        .await
        .unwrap();
    assert_eq!(me["eligible"], false);
    let settings = serde_json::from_value(json!({"minutes":30,"language":"python"}))?;
    assert_eq!(
        sessions::prepare(State(hosted), Extension(owner), Json(settings))
            .await
            .unwrap_err()
            .0,
        429
    );
    assert_eq!(
        post("chatgpt/disconnect", json!({"account":id}))
            .await?
            .json::<Value>()
            .await?["revoked"],
        true
    );
    assert!(plan.check(owner, account).await.is_err());
    fs::remove_dir_all(dir)?;
    sqlx::query("DELETE FROM prep.interviews WHERE id=$1 AND owner=$2")
        .bind(interview)
        .bind(owner)
        .execute(&db)
        .await?;
    Ok(())
}
