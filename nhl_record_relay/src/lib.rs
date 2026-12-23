use axum::{
    Router,
    extract::{Path, Request, State},
    http::{HeaderMap, HeaderName, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{Connection, ErrorCode, OpenFlags, OptionalExtension, params};
use serde::{Deserialize, de::IgnoredAny};
use serde_json::value::RawValue;
use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{Semaphore, mpsc, oneshot};
use tower_http::cors::CorsLayer;
use tracing::{error, info, warn};
use tracing_subscriber::EnvFilter;

// configuration defaults
// maybe move this to defaults.rs?
pub const APP_HEADER: &str = "x-histos-app";
pub const APP_NAME: &str = "hokej";
pub const WEB_BASE: &str = "https://api-web.nhle.com";
pub const STATS_BASE: &str = "https://api.nhle.com";
pub const ASSETS_BASE: &str = "https://assets.nhle.com";
pub const RATE_BURST: u32 = 120;
pub const RATE_PER_SEC: f64 = 2.0;
const PREGAME_GAP: u64 = 60;
const LIVE_GAP: u64 = 15;
const CLOSED_GAP: u64 = 600;
const SETTLED_GAP: u64 = 4 * 3600;
const SETTLE_AFTER: u64 = 7 * 86400;
const SCHEDULE_TTL: u64 = 20;
const INFLIGHT_MAX: usize = 1024;
const BUCKETS_MAX: usize = 10_000;
const LOGO_MAX: usize = 512 * 1024;
const READERS: u32 = 8;
const BODY_MAX: usize = 8 * 1024 * 1024;
const UPSTREAM_PARALLEL: usize = 8;
const UPSTREAM_TIMEOUT: Duration = Duration::from_secs(5);
pub mod defaults;


/* Data Strucutres ---------------------------------------------------------- */
pub struct Config {
    pub cache_dir: PathBuf,
    pub web_base: String,
    pub stats_base: String,
    pub assets_base: String,
    pub index: Option<PathBuf>,
    pub bind: SocketAddr,
    pub rate_burst: u32,
    pub rate_per_sec: f64,
}

impl Config {
    pub fn new(cache_dir: PathBuf) -> Self {
        Self {
            cache_dir,
            web_base: WEB_BASE.into(),
            stats_base: STATS_BASE.into(),
            assets_base: ASSETS_BASE.into(),
            index: None,
            bind: defaults::BIND.parse().expect("defaults::BIND"),
            rate_burst: RATE_BURST,
            rate_per_sec: RATE_PER_SEC,
        }
    }
}

pub fn init_logging() {
    use std::io::IsTerminal;
    let filter = std::env::var("RUST_LOG")
        .ok()
        .and_then(|v| EnvFilter::try_new(v).ok())
        .unwrap_or_else(|| EnvFilter::new("info"));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .with_ansi(std::io::stderr().is_terminal())
        .init();
}

#[derive(Debug)]
pub enum RelayError {
    BadId,
    Upstream,
    UnknownState,
    Busy,
    Overloaded,
    Storage,
}

impl IntoResponse for RelayError {
    fn into_response(self) -> Response {
        match self {
            Self::BadId => StatusCode::BAD_REQUEST,
            Self::Upstream | Self::UnknownState => StatusCode::BAD_GATEWAY,
            Self::Busy | Self::Overloaded => StatusCode::SERVICE_UNAVAILABLE,
            Self::Storage => StatusCode::INTERNAL_SERVER_ERROR,
        }
        .into_response()
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct GameId(pub u32);

impl GameId {
    pub fn parse(s: &str) -> Option<Self> {
        let ok = s.len() == 10
            && s.bytes().all(|b| b.is_ascii_digit())
            && s >= "2009020000";
        ok.then(|| Self(s.parse().expect("10 digits fit u32")))
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum GameState {
    Fut,
    Pre,
    Live,
    Crit,
    Final,
    Off,
}

impl GameState {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "FUT" => Self::Fut,
            "PRE" => Self::Pre,
            "LIVE" => Self::Live,
            "CRIT" => Self::Crit,
            "FINAL" => Self::Final,
            "OFF" => Self::Off,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fut => "FUT",
            Self::Pre => "PRE",
            Self::Live => "LIVE",
            Self::Crit => "CRIT",
            Self::Final => "FINAL",
            Self::Off => "OFF",
        }
    }

    pub fn closed(self) -> bool {
        matches!(self, Self::Final | Self::Off)
    }
}

// this is the most important data
pub struct GameRecord {
    pub id: GameId,
    pub state: GameState,
    pub fetched_at: u64,
    pub off_since: Option<u64>,
    pub hash: [u8; 32],
    // combines pbp and shifts into one blob
    pub body: Vec<u8>,
}

impl GameRecord {
    pub fn check(&self, id: GameId) {
        assert_eq!(self.id, id);
        assert!(!self.state.closed() || self.off_since.is_some());
        assert!(self.off_since.is_none_or(|o| o <= self.fetched_at));
        assert!(!self.body.is_empty());
    }

    pub fn etag(&self) -> String {
        let hex: String =
            self.hash.iter().map(|b| format!("{b:02x}")).collect();
        format!("\"{hex}\"")
    }

    fn shifts(&self) -> &[u8] {
        #[derive(Deserialize)]
        struct Stored<'a> {
            #[serde(borrow)]
            shifts: &'a RawValue,
        }
        let stored: Stored =
            serde_json::from_slice(&self.body).expect("stored body");
        stored.shifts.get().as_bytes()
    }

    fn shifts_missing(&self) -> bool {
        self.body.ends_with(br#","shifts":null}"#)
    }
}

pub fn due(r: &GameRecord, now: u64) -> bool {
    let closed_age = r.off_since.map_or(0, |o| now.saturating_sub(o));
    let gap = match r.state {
        GameState::Fut | GameState::Pre => PREGAME_GAP,
        GameState::Live | GameState::Crit => LIVE_GAP,
        _ if r.shifts_missing() => PREGAME_GAP,
        GameState::Final | GameState::Off if closed_age < SETTLE_AFTER => {
            CLOSED_GAP
        }
        GameState::Final | GameState::Off => SETTLED_GAP,
    };
    now.saturating_sub(r.fetched_at) >= gap
}

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY,
    state TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    off_since INTEGER,
    hash BLOB NOT NULL,
    body BLOB NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS logos (
    file TEXT PRIMARY KEY,
    body BLOB NOT NULL,
    fetched_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS schedules (
    date TEXT PRIMARY KEY,
    body BLOB NOT NULL,
    fetched_at INTEGER NOT NULL
) STRICT;";

#[derive(Clone, Copy, Debug)]
enum Blob {
    Logo,
    Schedule,
}

impl Blob {
    fn select(self) -> &'static str {
        match self {
            Self::Logo => "SELECT body, fetched_at FROM logos WHERE file = ?1",
            Self::Schedule => {
                "SELECT body, fetched_at FROM schedules WHERE date = ?1"
            }
        }
    }

    fn upsert(self) -> &'static str {
        match self {
            Self::Logo => {
                "INSERT INTO logos (file, body, fetched_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT (file) DO UPDATE SET body = excluded.body,
                 fetched_at = excluded.fetched_at"
            }
            Self::Schedule => {
                "INSERT INTO schedules (date, body, fetched_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT (date) DO UPDATE SET body = excluded.body,
                 fetched_at = excluded.fetched_at"
            }
        }
    }
}

enum Write {
    Game {
        r: GameRecord,
        old_hash: Option<[u8; 32]>,
        done: oneshot::Sender<Result<GameRecord, rusqlite::Error>>,
    },
    Blob {
        kind: Blob,
        key: String,
        body: Vec<u8>,
        now: u64,
    },
}

pub struct Store {
    write: mpsc::Sender<Write>,
    read: r2d2::Pool<SqliteConnectionManager>,
}

fn write_game(
    c: &Connection,
    r: GameRecord,
    old_hash: Option<[u8; 32]>,
) -> Result<GameRecord, rusqlite::Error> {
    let t = r.fetched_at;
    let n = if old_hash == Some(r.hash) {
        c.execute(
            "UPDATE games SET fetched_at = ?2 WHERE id = ?1",
            params![r.id.0, t],
        )
    } else {
        c.execute(
            "INSERT INTO games
             (id, state, fetched_at, off_since, hash, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (id) DO UPDATE SET state = excluded.state,
             fetched_at = excluded.fetched_at,
             off_since = excluded.off_since, hash = excluded.hash,
             body = excluded.body",
            params![r.id.0, r.state.as_str(), t, r.off_since, r.hash, r.body],
        )
    }?;
    assert_eq!(n, 1);
    Ok(r)
}

fn writer(c: Connection, mut queue: mpsc::Receiver<Write>) {
    while let Some(w) = queue.blocking_recv() {
        match w {
            Write::Game { r, old_hash, done } => {
                let _ = done.send(write_game(&c, r, old_hash));
            }
            Write::Blob {
                kind,
                key,
                body,
                now,
            } => {
                let n = c.execute(kind.upsert(), params![key, body, now]);
                if let Err(e) = n {
                    error!(?kind, key, error = %e, "blob write");
                }
            }
        }
    }
}

fn db_error(id: GameId, e: rusqlite::Error) -> RelayError {
    let code = e.sqlite_error_code();
    if matches!(
        code,
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked)
    ) {
        error!(game_id = id.0, error = %e, "database busy");
        RelayError::Busy
    } else {
        error!(game_id = id.0, error = %e, "database error");
        RelayError::Storage
    }
}

impl Store {
    pub fn open(path: &std::path::Path) -> Self {
        let db = Connection::open(path).expect("db");
        db.busy_timeout(Duration::ZERO).expect("busy timeout");
        db.execute_batch(SCHEMA).expect("schema");
        let has_body: bool = db
            .query_row(
                "SELECT count(*) FROM pragma_table_info('games')
                 WHERE name = 'body'",
                [],
                |r| r.get(0),
            )
            .expect("schema check");
        if !has_body {
            db.execute_batch("DROP TABLE games;")
                .and_then(|()| db.execute_batch(SCHEMA))
                .expect("schema migrate");
        }
        let flags =
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let read = r2d2::Pool::builder()
            .max_size(READERS)
            .build(
                SqliteConnectionManager::file(path)
                    .with_flags(flags)
                    .with_init(|c| c.busy_timeout(Duration::ZERO)),
            )
            .expect("read pool");
        let (write, queue) = mpsc::channel(INFLIGHT_MAX);
        std::thread::Builder::new()
            .name("relay-writer".into())
            .spawn(move || writer(db, queue))
            .expect("writer thread");
        Self { write, read }
    }

    pub async fn get(
        &self,
        id: GameId,
    ) -> Result<Option<GameRecord>, RelayError> {
        let pool = self.read.clone();
        let got = tokio::task::spawn_blocking(move || {
            let Ok(c) = pool.get() else {
                return Err(None);
            };
            c.query_row(
                "SELECT id, state, fetched_at, off_since, hash, body
                 FROM games WHERE id = ?1",
                [id.0],
                |r| {
                    let state: String = r.get(1)?;
                    Ok(GameRecord {
                        id: GameId(r.get(0)?),
                        state: GameState::parse(&state).expect("stored state"),
                        fetched_at: r.get(2)?,
                        off_since: r.get(3)?,
                        hash: r.get(4)?,
                        body: r.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(Some)
        })
        .await
        .expect("db task")
        .map_err(|e| match e {
            Some(e) => db_error(id, e),
            None => {
                error!(game_id = id.0, "read pool exhausted");
                RelayError::Busy
            }
        })?;
        if let Some(r) = &got {
            r.check(id);
        }
        Ok(got)
    }

    pub async fn put(
        &self,
        r: GameRecord,
        old_hash: Option<[u8; 32]>,
    ) -> Result<GameRecord, RelayError> {
        assert_eq!(*blake3::hash(&r.body).as_bytes(), r.hash);
        let id = r.id;
        let (done, result) = oneshot::channel();
        let job = Write::Game { r, old_hash, done };
        if self.write.send(job).await.is_err() {
            error!(game_id = id.0, "writer stopped");
            return Err(RelayError::Storage);
        }
        match result.await {
            Ok(r) => r.map_err(|e| db_error(id, e)),
            Err(_) => {
                error!(game_id = id.0, "writer stopped");
                Err(RelayError::Storage)
            }
        }
    }

    async fn blob(&self, kind: Blob, key: String) -> Option<(Vec<u8>, u64)> {
        let pool = self.read.clone();
        tokio::task::spawn_blocking(move || {
            let c = pool.get().ok()?;
            c.query_row(kind.select(), [&key], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()
                .inspect_err(|e| error!(?kind, key, error = %e, "blob read"))
                .ok()?
        })
        .await
        .expect("db task")
    }

    async fn put_blob(
        &self,
        kind: Blob,
        key: String,
        body: Vec<u8>,
        now: u64,
    ) -> Vec<u8> {
        let job = Write::Blob {
            kind,
            key: key.clone(),
            body: body.clone(),
            now,
        };
        if let Err(e) = self.write.send(job).await {
            error!(?kind, key, error = %e, "blob write dropped");
        }
        body
    }
}

pub struct Upstream {
    pub http: reqwest::Client,
    pub web: String,
    pub stats: String,
    slots: Semaphore,
}

impl Upstream {
    pub fn new(web: String, stats: String) -> Self {
        let http = reqwest::Client::builder()
            .timeout(UPSTREAM_TIMEOUT)
            .user_agent("nhl_record_relay")
            .build()
            .expect("http client");
        let slots = Semaphore::new(UPSTREAM_PARALLEL);
        Self {
            http,
            web,
            stats,
            slots,
        }
    }

    pub async fn get(&self, url: String) -> Option<Vec<u8>> {
        let _slot = self.slots.acquire().await.ok()?;
        let started = Instant::now();
        match self.read(&url).await {
            Ok(body) => Some(body),
            Err(reason) => {
                let ms = started.elapsed().as_millis() as u64;
                error!(url, reason, ms, "upstream request failed");
                None
            }
        }
    }

    async fn read(&self, url: &str) -> Result<Vec<u8>, String> {
        // Display omits the cause, so a timeout would look like any other error
        let cause = |e: reqwest::Error| format!("{:?}", e.without_url());
        let mut r = self.http.get(url).send().await.map_err(cause)?;
        if !r.status().is_success() {
            return Err(r.status().to_string());
        }
        if r.content_length().is_some_and(|n| n as usize > BODY_MAX) {
            return Err("body too large".into());
        }
        let mut body = Vec::new();
        while let Some(chunk) = r.chunk().await.map_err(cause)? {
            if body.len() + chunk.len() > BODY_MAX {
                return Err("body too large".into());
            }
            body.extend_from_slice(&chunk);
        }
        if body.is_empty() {
            return Err("empty body".into());
        }
        Ok(body)
    }

    pub async fn fetch(
        &self,
        id: GameId,
        old: Option<&GameRecord>,
        now: u64,
    ) -> Result<GameRecord, RelayError> {
        let n = id.0;
        let (pbp, shifts) = tokio::join!(
            self.get(format!("{}/v1/gamecenter/{n}/play-by-play", self.web)),
            self.get(format!(
                "{}/stats/rest/en/shiftcharts?cayenneExp=gameId={n}",
                self.stats
            )),
        );
        let pbp = pbp.ok_or(RelayError::Upstream)?;
        #[derive(Deserialize)]
        struct Head<'a> {
            id: u32,
            #[serde(rename = "gameState", borrow)]
            game_state: &'a str,
        }
        let head: Head =
            serde_json::from_slice(&pbp).map_err(|_| RelayError::Upstream)?;
        if head.id != n {
            error!(game_id = n, pbp_id = head.id, "pbp for another game");
            return Err(RelayError::Upstream);
        }
        let Some(state) = GameState::parse(head.game_state) else {
            error!(
                game_id = n,
                raw_state = head.game_state,
                stored_row = old.is_some(),
                "unknown gameState"
            );
            return Err(RelayError::UnknownState);
        };
        let shifts = shifts.filter(|s| {
            serde_json::from_slice::<IgnoredAny>(s)
                .inspect_err(|e| error!(game_id = n, error = %e, "bad shifts"))
                .is_ok()
        });
        let shifts = shifts
            .as_deref()
            .or_else(|| old.map(GameRecord::shifts))
            .unwrap_or(b"null");
        let mut body = Vec::with_capacity(pbp.len() + shifts.len() + 64);
        body.extend_from_slice(
            format!(r#"{{"id":{n},"state":"{}","pbp":"#, state.as_str())
                .as_bytes(),
        );
        body.extend_from_slice(&pbp);
        body.extend_from_slice(br#","shifts":"#);
        body.extend_from_slice(shifts);
        body.push(b'}');
        let off_since = old
            .and_then(|r| r.off_since)
            .or(state.closed().then_some(now));
        let r = GameRecord {
            id,
            state,
            fetched_at: now,
            off_since,
            hash: *blake3::hash(&body).as_bytes(),
            body,
        };
        r.check(id);
        Ok(r)
    }
}

type Locks = Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>;

struct Relay {
    cfg: Config,
    clock: Option<Arc<AtomicU64>>,
    upstream: Upstream,
    store: Store,
    locks: Locks,
    inflight: Semaphore,
    buckets: Mutex<HashMap<IpAddr, (f64, Instant)>>,
}

struct KeyLock<'a> {
    locks: &'a Locks,
    key: String,
    guard: Option<tokio::sync::OwnedMutexGuard<()>>,
}

impl Drop for KeyLock<'_> {
    fn drop(&mut self) {
        self.guard.take();
        let mut locks = self.locks.lock().unwrap();
        if locks
            .get(&self.key)
            .is_some_and(|l| Arc::strong_count(l) == 1)
        {
            locks.remove(&self.key);
        }
    }
}

fn game_key(id: GameId) -> String {
    format!("game_{}", id.0)
}

impl Relay {
    fn now(&self) -> u64 {
        match &self.clock {
            Some(c) => c.load(Ordering::SeqCst),
            None => SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_secs(),
        }
    }

    async fn key_lock(&self, key: String) -> KeyLock<'_> {
        let lock = self
            .locks
            .lock()
            .unwrap()
            .entry(key.clone())
            .or_default()
            .clone();
        let guard = lock.lock_owned().await;
        KeyLock {
            locks: &self.locks,
            key,
            guard: Some(guard),
        }
    }

    async fn record(
        self: &Arc<Self>,
        id: GameId,
    ) -> Result<GameRecord, RelayError> {
        match self.store.get(id).await? {
            Some(r) if r.state.closed() => {
                if due(&r, self.now()) {
                    self.refresh_in_background(id);
                }
                Ok(r)
            }
            _ => self.refresh(id).await,
        }
    }

    fn refresh_in_background(self: &Arc<Self>, id: GameId) {
        // A held key means a fetch is running. Without this check, opens during
        // an NHL outage would queue one timeout each.
        if self.locks.lock().unwrap().contains_key(&game_key(id)) {
            return;
        }
        let relay = Arc::clone(self);
        tokio::spawn(async move {
            let _ = relay.refresh(id).await;
        });
    }

    async fn refresh(&self, id: GameId) -> Result<GameRecord, RelayError> {
        let _lock = self.key_lock(game_key(id)).await;
        let mut old = self.store.get(id).await?;
        let now = self.now().max(old.as_ref().map_or(0, |r| r.fetched_at));
        if let Some(fresh) = old.take_if(|r| !due(r, now)) {
            return Ok(fresh);
        }
        let started = Instant::now();
        let got = self.upstream.fetch(id, old.as_ref(), now).await;
        let old_hash = old.as_ref().map(|r| r.hash);
        let outcome = match &got {
            Ok(r) if old_hash == Some(r.hash) => "unchanged",
            Ok(_) => "changed",
            Err(RelayError::UnknownState) => "unknown_state",
            Err(_) => "upstream_down",
        };
        info!(
            game_id = id.0,
            outcome,
            ms = started.elapsed().as_millis() as u64,
            "game fetch"
        );
        match (got, old) {
            (Ok(r), _) => self.store.put(r, old_hash).await,
            (Err(_), Some(old)) => {
                error!(game_id = id.0, "fetch failed, serving stored row");
                Ok(old)
            }
            (Err(e), None) => Err(e),
        }
    }

    async fn schedule(&self, date: &str) -> Result<Vec<u8>, StatusCode> {
        let _lock = self.key_lock(format!("sched_{date}")).await;
        let now = self.now();
        let mut stored = self.store.blob(Blob::Schedule, date.into()).await;
        if let Some((body, _)) =
            stored.take_if(|(_, at)| now.saturating_sub(*at) < SCHEDULE_TTL)
        {
            return Ok(body);
        }
        let started = Instant::now();
        let url = format!("{}/v1/schedule/{date}", self.upstream.web);
        let got = self.upstream.get(url).await;
        info!(
            date,
            ok = got.is_some(),
            ms = started.elapsed().as_millis() as u64,
            "schedule fetch"
        );
        let Some(body) = got else {
            return stored.map(|(b, _)| b).ok_or(StatusCode::BAD_GATEWAY);
        };
        Ok(self.store.put_blob(Blob::Schedule, date.into(), body, now).await)
    }

    fn take_token(&self, ip: IpAddr) -> bool {
        let (burst, rate) = (self.cfg.rate_burst as f64, self.cfg.rate_per_sec);
        let t = Instant::now();
        let mut b = self.buckets.lock().unwrap();
        if b.len() >= BUCKETS_MAX {
            b.retain(|_, (tokens, at)| {
                *tokens + t.duration_since(*at).as_secs_f64() * rate < burst
            });
        }
        let (tokens, at) = b.entry(ip).or_insert((burst, t));
        *tokens =
            (*tokens + t.duration_since(*at).as_secs_f64() * rate).min(burst);
        *at = t;
        assert!(*tokens >= 0.0 && *tokens <= burst);
        if *tokens < 1.0 {
            return false;
        }
        *tokens -= 1.0;
        true
    }
}

fn matches_etag(headers: &HeaderMap, etag: &str) -> bool {
    headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|t| t.trim() == etag))
}

async fn game(
    State(r): State<Arc<Relay>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, RelayError> {
    let id = GameId::parse(&id).ok_or(RelayError::BadId)?;
    let rec = r.record(id).await?;
    rec.check(id);
    let etag = rec.etag();
    let cache = (header::CACHE_CONTROL, "max-age=15".to_owned());
    if matches_etag(&headers, &etag) {
        let h = [(header::ETAG, etag), cache];
        return Ok((StatusCode::NOT_MODIFIED, h).into_response());
    }
    let h = [
        (header::CONTENT_TYPE, "application/json".to_owned()),
        (header::ETAG, etag),
        cache,
    ];
    Ok((h, rec.body).into_response())
}

fn valid_date(d: &str) -> bool {
    let b = d.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let num = |r: std::ops::Range<usize>| -> Option<u32> {
        b[r.clone()]
            .iter()
            .all(u8::is_ascii_digit)
            .then(|| d[r].parse().ok())?
    };
    let (Some(y), Some(m), Some(day)) = (num(0..4), num(5..7), num(8..10))
    else {
        return false;
    };
    if y < 2009 || (y == 2009 && m < 10) {
        return false;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let max = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=max).contains(&day)
}

async fn schedule(
    State(r): State<Arc<Relay>>,
    Path(date): Path<String>,
) -> Response {
    if !valid_date(&date) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match r.schedule(&date).await {
        Ok(body) => {
            let h = [
                (header::CONTENT_TYPE, "application/json".to_owned()),
                (header::CACHE_CONTROL, format!("max-age={SCHEDULE_TTL}")),
            ];
            (h, body).into_response()
        }
        Err(code) => code.into_response(),
    }
}

async fn require_app(req: Request, next: Next) -> Response {
    if req.headers().get(APP_HEADER).is_some_and(|v| v == APP_NAME) {
        next.run(req).await
    } else {
        StatusCode::FORBIDDEN.into_response()
    }
}

fn client_ip(req: &Request) -> IpAddr {
    let peer = req
        .extensions()
        .get::<axum::extract::ConnectInfo<SocketAddr>>()
        .map(|c| c.0.ip());
    match peer {
        Some(ip) if !ip.is_loopback() => ip,
        _ => req
            .headers()
            .get("cf-connecting-ip")
            .and_then(|v| v.to_str().ok()?.parse().ok())
            .unwrap_or(IpAddr::from([127, 0, 0, 1])),
    }
}

async fn guard(
    State(r): State<Arc<Relay>>,
    req: Request,
    next: Next,
) -> Response {
    let Ok(_slot) = r.inflight.try_acquire() else {
        return RelayError::Overloaded.into_response();
    };
    if !r.take_token(client_ip(&req)) {
        warn!("request rejected by the rate limit");
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    next.run(req).await
}

async fn index(State(r): State<Arc<Relay>>) -> Response {
    let Some(path) = &r.cfg.index else {
        return StatusCode::NOT_FOUND.into_response();
    };
    match tokio::fs::read(path).await {
        Ok(body) => (
            [
                (header::CONTENT_TYPE, "text/html; charset=utf-8"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            body,
        )
            .into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

fn valid_logo(f: &str) -> bool {
    let Some(stem) = f.strip_suffix(".svg") else {
        return false;
    };
    let Some(rest) = stem
        .strip_suffix("_dark")
        .or_else(|| stem.strip_suffix("_light"))
    else {
        return false;
    };
    let b = rest.as_bytes();
    if b.len() < 3 || !b[..3].iter().all(u8::is_ascii_uppercase) {
        return false;
    }
    match &rest[3..] {
        "" | "_secondary" => true,
        s => {
            let s = s.as_bytes();
            s.len() == 18
                && s[0] == b'_'
                && s[9] == b'-'
                && s[1..9].iter().chain(&s[10..]).all(u8::is_ascii_digit)
        }
    }
}

// The NHL keeps club, national-team and all-star art in separate folders;
// the schedule names the folder, so the relay accepts only these three.
const LOGO_FOLDERS: [&str; 3] = ["nhl", "ntl", "exhib"];

async fn fetch_logo(r: &Relay, folder: &str, file: &str) -> Option<Vec<u8>> {
    let url = format!("{}/logos/{folder}/svg/{file}", r.cfg.assets_base);
    let _slot = r.upstream.slots.acquire().await.ok()?;
    let resp = r.upstream.http.get(url).send().await.ok()?;
    let svg = resp.status().is_success()
        && resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("image/svg+xml"));
    if !svg || resp.content_length().is_some_and(|n| n as usize > LOGO_MAX) {
        return None;
    }
    let b = resp.bytes().await.ok()?;
    (b.len() <= LOGO_MAX).then(|| b.to_vec())
}

async fn logo(
    State(r): State<Arc<Relay>>,
    Path((folder, file)): Path<(String, String)>,
) -> Response {
    if !LOGO_FOLDERS.contains(&folder.as_str()) || !valid_logo(&file) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let key = format!("{folder}/{file}");
    let _lock = r.key_lock(format!("logo_{key}")).await;
    let body = match r.store.blob(Blob::Logo, key.clone()).await {
        Some((b, _)) => b,
        None => {
            let Some(b) = fetch_logo(&r, &folder, &file).await else {
                return StatusCode::BAD_GATEWAY.into_response();
            };
            r.store.put_blob(Blob::Logo, key, b, r.now()).await
        }
    };
    (
        [
            (header::CONTENT_TYPE, "image/svg+xml"),
            (header::CONTENT_SECURITY_POLICY, "sandbox"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CACHE_CONTROL, "public, max-age=604800, immutable"),
        ],
        body,
    )
        .into_response()
}

pub fn relay(cfg: Config) -> Router {
    build(cfg, None)
}

/// `clock` holds Unix seconds and replaces the system clock.
pub fn relay_with_clock(cfg: Config, clock: Arc<AtomicU64>) -> Router {
    build(cfg, Some(clock))
}

fn build(cfg: Config, clock: Option<Arc<AtomicU64>>) -> Router {
    assert!(cfg.rate_burst >= 1 && cfg.rate_per_sec > 0.0);
    std::fs::create_dir_all(&cfg.cache_dir).expect("cache dir");
    let store = Store::open(&cfg.cache_dir.join("relay.db"));
    let upstream = Upstream::new(cfg.web_base.clone(), cfg.stats_base.clone());
    let cors = CorsLayer::new()
        .allow_origin(tower_http::cors::Any)
        .allow_methods([Method::GET])
        .allow_headers([HeaderName::from_static(APP_HEADER)])
        .expose_headers([header::ETAG])
        .max_age(Duration::from_secs(86400));
    let serve_index = cfg.index.is_some();
    let relay = Arc::new(Relay {
        cfg,
        clock,
        upstream,
        store,
        locks: Mutex::default(),
        inflight: Semaphore::new(INFLIGHT_MAX),
        buckets: Mutex::default(),
    });
    let router = Router::new()
        .route("/v1/game/{id}", get(game))
        .route("/v1/schedule/{date}", get(schedule))
        .route_layer(middleware::from_fn(require_app))
        .route("/logo/{folder}/{file}", get(logo))
        .layer(cors);
    let router = if serve_index {
        router.route("/", get(index))
    } else {
        router
    };
    router
        .layer(middleware::from_fn_with_state(relay.clone(), guard))
        .with_state(relay)
}
