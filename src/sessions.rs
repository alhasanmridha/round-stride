use crate::*;
use axum::extract::{Extension, Path};
use chrono::{Datelike, Days, NaiveDate};
use serde::Deserialize;
use sqlx::{FromRow, Postgres, Transaction};

pub(crate) const STALE: Error = Error(
    StatusCode::CONFLICT,
    "This interview changed. Resume it to restore the latest draft.",
);
const LIMIT: Error = Error(
    StatusCode::TOO_MANY_REQUESTS,
    "Your next interview is available Monday at 00:00 UTC.",
);
const INVALID: Error = Error(
    StatusCode::UNPROCESSABLE_ENTITY,
    "Check your duration, language, revision and input.",
);
const OPEN: &str = "SELECT * FROM prep.interviews WHERE owner=$1 AND state IN ('preparing','active','discussion') FOR UPDATE";
type Tx = Transaction<'static, Postgres>;

#[derive(FromRow)]
pub struct Session {
    pub id: Uuid,
    pub owner: Uuid,
    pub mode: Option<String>,
    pub plan_account: Option<Uuid>,
    pub turns: Value,
    pub plan_limited: bool,
    pub retry_until: Option<DateTime<Utc>>,
    pub lease_until: Option<DateTime<Utc>>,
    pub minutes: i16,
    pub language: String,
    pub state: String,
    pub problem: Option<String>,
    pub started_at: Option<DateTime<Utc>>,
    pub deadline: Option<DateTime<Utc>>,
    pub controller: Option<Uuid>,
    pub source: String,
    pub revision: i32,
    pub edited_at: DateTime<Utc>,
    pub warned: bool,
    pub notes: String,
    pub checks: Value,
    pub report: Option<Value>,
}
impl Session {
    pub fn mode<'a>(&'a self, app: &Services) -> &'a str {
        self.mode.as_deref().unwrap_or_else(|| app.default_mode())
    }
    pub fn public(&self, app: &Services) -> Value {
        let live = matches!(self.state.as_str(), "active" | "discussion");
        let feedback = if let Some(expiry) = self.retry_until {
            if expiry <= Utc::now() {
                "expired"
            } else if self.lease_until.is_some_and(|t| t > Utc::now()) {
                "retrying"
            } else {
                "retryable"
            }
        } else if self.report.as_ref().is_some_and(|r| r["ai"] == true) {
            "ready"
        } else {
            "limited"
        };
        let problem = self.problem.as_deref().map(problems::get);
        let followup = if self.state == "discussion" {
            problem.map(|p| &p.followup)
        } else {
            None
        };
        json!({"id":self.id,"mode":self.mode(app),"feedback":feedback,"retry_until":self.retry_until,
          "turns":live.then_some(&self.turns),"plan_limited":self.plan_limited,
          "account":(live || matches!(feedback,"retryable"|"retrying")).then_some(self.plan_account),
          "minutes":self.minutes,"language":self.language,"state":self.state,
          "problem":problem,"started_at":self.started_at,"deadline":self.deadline,"server_time":Utc::now(),
          "revision":self.revision,"source":self.source,"report":self.report,"followup":followup})
    }
    fn editable(&self, controller: Uuid) -> Result<(), Error> {
        if self.controller != Some(controller)
            || self.state != "active"
            || self.deadline.is_none_or(|t| t <= Utc::now())
        {
            return Err(STALE);
        }
        Ok(())
    }
}
fn monday(now: DateTime<Utc>) -> NaiveDate {
    now.date_naive() - Days::new(now.weekday().num_days_from_monday().into())
}
async fn used(tx: &mut Tx, owner: Uuid, week: NaiveDate) -> Result<bool, Error> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM prep.interviews WHERE owner=$1 AND charge_week=$2)",
    )
    .bind(owner)
    .bind(week)
    .fetch_one(&mut **tx)
    .await?)
}
pub(crate) async fn locked(tx: &mut Tx, owner: Uuid, id: Uuid) -> Result<Session, Error> {
    Ok(
        sqlx::query_as("SELECT * FROM prep.interviews WHERE id=$1 AND owner=$2 FOR UPDATE")
            .bind(id)
            .bind(owner)
            .fetch_one(&mut **tx)
            .await?,
    )
}

pub async fn me(State(app): State<App>, Extension(owner): Extension<Uuid>) -> Api {
    let week = monday(Utc::now());
    let mut tx = app.db.begin().await?;
    let active = sqlx::query_as::<_, Session>(OPEN)
        .bind(owner)
        .fetch_optional(&mut *tx)
        .await?
        .filter(|s| s.state != "preparing");
    let eligible = active.is_none() && (app.local || !used(&mut tx, owner, week).await?);
    tx.commit().await?;
    Ok(Json(
        json!({"eligible":eligible,"active":active.map(|s|s.public(&app)),
        "reset":(!app.local).then(||(week+Days::new(7)).and_hms_opt(0,0,0).unwrap().and_utc())}),
    ))
}

pub async fn history(State(app): State<App>, Extension(owner): Extension<Uuid>) -> Api {
    let rows:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',id,'language',language,'minutes',minutes,'started_at',started_at,'state',state,'problem',problem,'retryable',retry_until>now()) FROM
        (SELECT id,language,minutes,started_at,state,problem,retry_until,row_number() OVER(ORDER BY started_at DESC) AS position
         FROM prep.interviews WHERE owner=$1 AND state IN ('scoring','complete')) history
        WHERE position<=100 OR retry_until>now() ORDER BY started_at DESC")
        .bind(owner).fetch_all(&app.db).await?;
    let list = rows
        .into_iter()
        .map(|mut row| {
            row["title"] = json!(problems::get(row["problem"].as_str().unwrap()).title);
            row
        })
        .collect::<Vec<_>>();
    Ok(Json(json!(list)))
}

#[derive(Deserialize)]
pub struct Options {
    mode: Option<String>,
    account: Option<Uuid>,
    minutes: i16,
    language: String,
}
pub async fn prepare(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Json(data): Json<Options>,
) -> Api {
    let mode = data.mode.as_deref().unwrap_or_else(|| app.default_mode());
    match mode {
        "chatgpt" if app.local => {
            data.account.ok_or(INVALID)?;
        }
        "voice" if app.ai.is_some() && data.account.is_none() => {}
        "practice" if app.local && data.account.is_none() => {}
        _ => return Err(INVALID),
    }
    if !matches!(data.minutes, 30 | 45) || problems::starter(&data.language).is_none() {
        return Err(INVALID);
    }
    let mut tx = app.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 0))")
        .bind(owner)
        .execute(&mut *tx)
        .await?;
    let open = sqlx::query_as::<_, Session>(OPEN)
        .bind(owner)
        .fetch_optional(&mut *tx)
        .await?;
    if let Some(s) = &open
        && s.state != "preparing"
    {
        return Ok(Json(s.public(&app)));
    }
    if !app.local && used(&mut tx, owner, monday(Utc::now())).await? {
        return Err(LIMIT);
    }
    if let Some(account) = data.account {
        app.plan()?.check(owner, account).await?;
    }
    let id = if let Some(s) = open {
        sqlx::query("UPDATE prep.interviews SET created_at=now() WHERE id=$1")
            .bind(s.id)
            .execute(&mut *tx)
            .await?;
        if s.minutes != data.minutes
            || s.language != data.language
            || s.mode(&app) != mode
            || s.plan_account != data.account
        {
            sqlx::query(
                "UPDATE prep.interviews SET created_at=now(),minutes=$2,language=$3,mode=$4,plan_account=$5,controller=NULL WHERE id=$1",
            )
            .bind(s.id)
            .bind(data.minutes)
            .bind(data.language).bind(mode).bind(data.account)
            .execute(&mut *tx)
            .await?;
        }
        s.id
    } else {
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO prep.interviews(id,owner,minutes,language,mode,plan_account) VALUES($1,$2,$3,$4,$5,$6)")
            .bind(id)
            .bind(owner)
            .bind(data.minutes)
            .bind(data.language).bind(mode).bind(data.account)
            .execute(&mut *tx)
            .await?;
        id
    };
    tx.commit().await?;
    Ok(Json(json!({"id":id,"state":"preparing"})))
}

#[derive(Deserialize)]
pub struct Start {
    mode: Option<String>,
    account: Option<Uuid>,
    controller: Uuid,
    minutes: i16,
    language: String,
}
pub async fn start(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Path(id): Path<Uuid>,
    Json(data): Json<Start>,
) -> Api {
    let mut tx = app.db.begin().await?;
    let s = locked(&mut tx, owner, id).await?;
    if s.mode(&app) != data.mode.as_deref().unwrap_or_else(|| app.default_mode())
        || s.plan_account != data.account
        || s.controller != Some(data.controller)
        || data.language != s.language
        || data.minutes != s.minutes
    {
        return Err(STALE);
    }
    if s.mode(&app) == "voice" && !voice::ready(&app, id, data.controller).await {
        return Err(UNAVAILABLE);
    }
    if s.state != "preparing" {
        return Ok(Json(s.public(&app)));
    }
    if let Some(account) = s.plan_account {
        app.plan()?.check(owner, account).await?;
    }
    let now = Utc::now();
    let week = monday(now);
    if !app.local && used(&mut tx, owner, week).await? {
        return Err(LIMIT);
    }
    let recent:Vec<String>=sqlx::query_scalar("SELECT problem FROM prep.interviews WHERE owner=$1 AND minutes=$2 AND problem IS NOT NULL ORDER BY started_at DESC")
        .bind(owner).bind(s.minutes).fetch_all(&mut *tx).await?;
    let p = problems::choose(s.minutes, &recent);
    let row:Session=sqlx::query_as("UPDATE prep.interviews SET state='active', problem=$2, started_at=$3, deadline=$4, charge_week=$5, source=$6, edited_at=$3,mode=$7 WHERE id=$1 RETURNING *")
        .bind(id).bind(&p.id).bind(now).bind(now+chrono::Duration::minutes(s.minutes.into())).bind((!app.local).then_some(week))
        .bind(problems::starter(&s.language).unwrap()).bind(s.mode(&app)).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(row.public(&app)))
}
pub async fn show(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Path(id): Path<Uuid>,
) -> Api {
    let row: Session = sqlx::query_as("SELECT * FROM prep.interviews WHERE id=$1 AND owner=$2")
        .bind(id)
        .bind(owner)
        .fetch_one(&app.db)
        .await?;
    Ok(Json(row.public(&app)))
}
#[derive(Deserialize)]
pub struct Edit {
    controller: Uuid,
    revision: i32,
    source: String,
}
async fn write(app: App, owner: Uuid, id: Uuid, edit: Edit, action: &str) -> Api {
    let mut tx = app.db.begin().await?;
    let s = locked(&mut tx, owner, id).await?;
    if action == "finish" && matches!(s.state.as_str(), "scoring" | "complete") {
        return Ok(Json(s.public(&app)));
    }
    if s.controller != Some(edit.controller) {
        return Err(STALE);
    }
    let locked_source = s.state == "discussion";
    if locked_source {
        if action != "finish" {
            return Err(STALE);
        }
    } else {
        s.editable(edit.controller)?
    }
    if edit.source.len() > 65536 {
        return Err(INVALID);
    }
    if edit.revision != s.revision && edit.source != s.source {
        return Err(STALE);
    }
    let state = match action {
        "finish" => "scoring",
        "discuss" if s.deadline.unwrap() > Utc::now() + chrono::Duration::seconds(90) => {
            "discussion"
        }
        "discuss" => "scoring",
        _ => "active",
    };
    let source = if locked_source { s.source } else { edit.source };
    let row:Session=sqlx::query_as("UPDATE prep.interviews SET revision=revision+(source<>$2)::int,source=$2,edited_at=now(),checked_in=false,state=$3,turns=CASE WHEN $3='scoring' THEN '[]'::jsonb ELSE turns END,turn_ids=CASE WHEN $3='scoring' THEN '{}'::uuid[] ELSE turn_ids END,ended_at=CASE WHEN $3='scoring' THEN now() END WHERE id=$1 RETURNING *")
        .bind(id).bind(source).bind(state).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(row.public(&app)))
}
macro_rules! writer {
    ($name:ident) => {
        pub async fn $name(
            State(app): State<App>,
            Extension(owner): Extension<Uuid>,
            Path(id): Path<Uuid>,
            Json(edit): Json<Edit>,
        ) -> Api {
            write(app, owner, id, edit, stringify!($name)).await
        }
    };
}
writer!(save);
writer!(finish);
writer!(discuss);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Run {
    controller: Uuid,
    request_id: Uuid,
    revision: i32,
    sample_id: Option<usize>,
    input: Option<String>,
}
pub async fn submit(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Path(id): Path<Uuid>,
    Json(data): Json<Run>,
) -> Api {
    let mut tx = app.db.begin().await?;
    let s = locked(&mut tx, owner, id).await?;
    s.editable(data.controller)?;
    if s.revision != data.revision {
        return Err(STALE);
    }
    let p = problems::get(s.problem.as_deref().unwrap());
    let (kind, input, expected) = match (data.sample_id, data.input) {
        (Some(n), None) => {
            let example = p.samples.get(n).ok_or(INVALID)?;
            (
                format!("sample-{n}"),
                example.input.clone(),
                Some(example.expected.clone()),
            )
        }
        (None, Some(input)) if input.len() <= 16384 => ("custom".into(), input, None),
        _ => return Err(INVALID),
    };
    let run = data.request_id;
    let response = Json(json!({"id":run,"revision":s.revision}));
    if let Some((rev, original)) = sqlx::query_as::<_, (i32, String)>(
        "SELECT revision,kind FROM prep.runs WHERE id=$1 AND interview_id=$2",
    )
    .bind(run)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    {
        if (rev, original) != (s.revision, kind) {
            return Err(STALE);
        }
        return Ok(response);
    }
    let(count,pending):(i64,bool)=sqlx::query_as("SELECT count(*),coalesce(bool_or(status='pending'),false) FROM prep.runs WHERE interview_id=$1")
        .bind(id).fetch_one(&mut *tx).await?;
    if pending || count >= 60 {
        return Err(Error(
            StatusCode::TOO_MANY_REQUESTS,
            "Wait for the current run. Each interview allows up to 60 runs.",
        ));
    }
    sqlx::query("UPDATE prep.interviews SET checked_in=false, edited_at=now() WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO prep.runs(id,interview_id,revision,kind) VALUES($1,$2,$3,$4)")
        .bind(run)
        .bind(id)
        .bind(s.revision)
        .bind(&kind)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tokio::spawn(async move {
        let output = runner::run(&app, &s.language, &s.source, &input, expected.as_deref()).await;
        let _=sqlx::query("UPDATE prep.runs SET status=$2,result=CASE WHEN EXISTS(SELECT 1 FROM prep.interviews WHERE id=$4 AND state='active') THEN $3 END WHERE id=$1 AND status='pending'")
            .bind(run).bind(&output.status).bind(json!({"stdout":output.stdout,"stderr":output.stderr,"expected":expected})).bind(id).execute(&app.db).await;
    });
    Ok(response)
}
pub async fn result(
    State(app): State<App>,
    Extension(owner): Extension<Uuid>,
    Path((id, run)): Path<(Uuid, Uuid)>,
) -> Api {
    Ok(Json(sqlx::query_scalar("SELECT jsonb_build_object('status',r.status,'revision',r.revision,'kind',r.kind,'result',r.result) FROM prep.runs r JOIN prep.interviews i ON i.id=r.interview_id WHERE i.owner=$1 AND i.id=$2 AND r.id=$3")
        .bind(owner).bind(id).bind(run).fetch_one(&app.db).await?))
}

#[test]
fn monday_reset_utc() {
    let t = |s: &str| monday(s.parse().unwrap()).to_string();
    assert_eq!(t("2026-12-27T23:59:59Z"), "2026-12-21");
    assert_eq!(t("2026-12-28T00:00:00Z"), "2026-12-28");
}
