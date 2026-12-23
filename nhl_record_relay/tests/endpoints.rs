use axum::{
    Router,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use rusqlite::Connection;
use serde_json::Value;
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicU64, AtomicUsize, Ordering},
};
use std::time::{Duration, Instant};

const ORIGIN: &str = "https://hockey.example";
const GAME: &str = "2026020224";
const OVERSIZED: &str = "2026029999";
const WRONG_ID: &str = "2026029998";
const OTHER_GAME: &str = "2026020225";
const T0: u64 = 1_800_000_000;
const DAY: u64 = 86400;

/// Captures relay logs. The relay runs on the test's current-thread
/// runtime, so a thread-local subscriber sees all of its events.
#[derive(Clone, Default)]
struct Logs(Arc<Mutex<Vec<u8>>>);

impl Logs {
    fn start() -> (Self, tracing::subscriber::DefaultGuard) {
        use tracing_subscriber::util::SubscriberInitExt;
        let logs = Logs::default();
        let guard = tracing_subscriber::fmt()
            .with_writer(logs.clone())
            .with_ansi(false)
            .with_max_level(tracing::Level::INFO)
            .set_default();
        (logs, guard)
    }
    fn matching(&self, needle: &str) -> Vec<String> {
        let b = self.0.lock().unwrap();
        String::from_utf8_lossy(&b)
            .lines()
            .filter(|l| l.contains(needle))
            .map(Into::into)
            .collect()
    }
}

impl std::io::Write for Logs {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for Logs {
    type Writer = Logs;
    fn make_writer(&'a self) -> Logs {
        self.clone()
    }
}

/// Scripted NHL upstream: counts hits per feed and fails on request.
#[derive(Default)]
struct Mock {
    state: Mutex<String>,
    /// Bumped to change the pbp body, and so the game hash.
    rev: AtomicUsize,
    /// "pbp", "shifts", "all", or "" for none.
    hang: Mutex<&'static str>,
    /// Play-by-play requests in progress, and the most seen at once.
    open: AtomicUsize,
    peak: AtomicUsize,
    /// "pbp", "shifts", "all", or "" for none.
    fail: Mutex<&'static str>,
    delay_ms: AtomicU64,
    pbp: AtomicUsize,
    boxscore: AtomicUsize,
    shifts: AtomicUsize,
    sched: AtomicUsize,
    logo: AtomicUsize,
}

impl Mock {
    fn set_state(&self, s: &str) {
        *self.state.lock().unwrap() = s.into();
    }
    fn fail(&self, feed: &'static str) {
        *self.fail.lock().unwrap() = feed;
    }
    fn hang(&self, feed: &'static str) {
        *self.hang.lock().unwrap() = feed;
    }
    /// Hits on pbp, boxscore, shifts.
    fn feeds(&self) -> [usize; 3] {
        [&self.pbp, &self.boxscore, &self.shifts]
            .map(|c| c.load(Ordering::SeqCst))
    }
    fn total(&self) -> usize {
        self.feeds().iter().sum::<usize>()
            + self.sched.load(Ordering::SeqCst)
            + self.logo.load(Ordering::SeqCst)
    }
    async fn feed(&self, name: &'static str, body: String) -> Response {
        let c = match name {
            "pbp" => &self.pbp,
            _ => &self.shifts,
        };
        c.fetch_add(1, Ordering::SeqCst);
        let hang = *self.hang.lock().unwrap();
        if hang == name || hang == "all" {
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
        let ms = self.delay_ms.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(ms)).await;
        let fail = *self.fail.lock().unwrap();
        if fail == name || fail == "all" {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
        body.into_response()
    }
}

async fn spawn(router: Router) -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, router).await.unwrap() });
    format!("http://{addr}")
}

fn client() -> reqwest::Client {
    let mut h = reqwest::header::HeaderMap::new();
    h.insert(
        nhl_record_relay::APP_HEADER,
        nhl_record_relay::APP_NAME.parse().unwrap(),
    );
    reqwest::Client::builder()
        .default_headers(h)
        .build()
        .unwrap()
}

async fn fetch(url: String) -> reqwest::Result<reqwest::Response> {
    client().get(url).send().await
}

type M = State<Arc<Mock>>;

async fn pbp(State(m): M, Path(id): Path<String>) -> Response {
    let rev = m.rev.load(Ordering::SeqCst);
    let state = m.state.lock().unwrap().clone();
    let body = match id.as_str() {
        OVERSIZED => "x".repeat(9 * 1024 * 1024),
        WRONG_ID => format!(r#"{{"id":{GAME},"gameState":"{state}"}}"#),
        _ => format!(
            r#"{{"id":{id},"gameState":"{state}","rev":{rev},"plays":[]}}"#
        ),
    };
    let open = m.open.fetch_add(1, Ordering::SeqCst) + 1;
    m.peak.fetch_max(open, Ordering::SeqCst);
    let r = m.feed("pbp", body).await;
    m.open.fetch_sub(1, Ordering::SeqCst);
    r
}

async fn boxscore(State(m): M) -> &'static str {
    m.boxscore.fetch_add(1, Ordering::SeqCst);
    "{}"
}

async fn shifts(State(m): M) -> Response {
    m.feed("shifts", r#"{"data":[],"total":0}"#.into()).await
}

async fn schedule(State(m): M, Path(d): Path<String>) -> Response {
    m.sched.fetch_add(1, Ordering::SeqCst);
    if *m.fail.lock().unwrap() == "schedule" {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    format!(
        r#"{{"date":"{d}","gameWeek":[
            {{"date":"{d}","games":[
                {{"id":{GAME},"gameState":"OFF"}},
                {{"id":{OTHER_GAME},"gameState":"FINAL"}},
                {{"id":2026020226,"gameState":"FUT"}}]}},
            {{"date":"2000-01-01","games":[
                {{"id":2026020227,"gameState":"OFF"}}]}}]}}"#
    )
    .into_response()
}

async fn logo(
    State(m): M,
    Path((_, f)): Path<(String, String)>,
) -> Response {
    m.logo.fetch_add(1, Ordering::SeqCst);
    let svg = "image/svg+xml";
    match f.as_str() {
        "HTM_dark.svg" => {
            ([("content-type", "text/html")], "<svg/>".to_owned())
        }
        "BIG_dark.svg" => ([("content-type", svg)], "x".repeat(600 * 1024)),
        _ => ([("content-type", svg)], format!("<svg id=\"{f}\"/>")),
    }
    .into_response()
}

fn upstream(m: Arc<Mock>) -> Router {
    Router::new()
        .route("/v1/gamecenter/{id}/play-by-play", get(pbp))
        .route("/v1/gamecenter/{id}/boxscore", get(boxscore))
        .route("/stats/rest/en/shiftcharts", get(shifts))
        .route("/v1/schedule/{date}", get(schedule))
        .route("/logos/{folder}/svg/{f}", get(logo))
        .with_state(m)
}

struct Env {
    relay: String,
    m: Arc<Mock>,
    dir: tempfile::TempDir,
    clock: Arc<AtomicU64>,
}

impl Env {
    fn tick(&self, secs: u64) {
        self.clock.fetch_add(secs, Ordering::SeqCst);
    }
    fn db(&self) -> Connection {
        let c = Connection::open(self.dir.path().join("relay.db")).unwrap();
        c.busy_timeout(Duration::from_secs(5)).unwrap();
        c
    }
    fn rows(&self) -> i64 {
        self.db()
            .query_row("SELECT count(*) FROM games", [], |r| r.get(0))
            .unwrap()
    }
    fn sql(&self, q: &str) {
        self.db().execute_batch(q).unwrap();
    }
    fn off_since(&self) -> Option<i64> {
        self.db()
            .query_row("SELECT off_since FROM games", [], |r| r.get(0))
            .unwrap()
    }
    async fn get(&self) -> (u16, String) {
        let r = fetch(format!("{}/v1/game/{GAME}", self.relay))
            .await
            .unwrap();
        (r.status().as_u16(), r.text().await.unwrap())
    }
    async fn json(&self) -> Value {
        let (code, body) = self.get().await;
        assert_eq!(code, 200, "{body}");
        serde_json::from_str(&body).unwrap()
    }
    /// Waits for a background refresh to reach the wanted play-by-play.
    async fn until_rev(&self, rev: u64) {
        for _ in 0..200 {
            if self.json().await["pbp"]["rev"] == rev {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("revision {rev} never served");
    }
}

fn count(dir: &std::path::Path, table: &str) -> i64 {
    Connection::open(dir.join("relay.db"))
        .unwrap()
        .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
        .unwrap()
}

/// The relay replies before its writer saves a schedule or a logo.
async fn until_count(dir: &std::path::Path, table: &str, want: i64) {
    for _ in 0..200 {
        if count(dir, table) == want {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("{table} never held {want} rows");
}

fn assert_only_db(dir: &std::path::Path) {
    for f in std::fs::read_dir(dir).unwrap() {
        let name = f.unwrap().file_name().into_string().unwrap();
        assert!(name.starts_with("relay.db"), "unexpected file {name}");
    }
}

async fn setup(state: &str) -> Env {
    setup_with(state, |_| {}).await
}

async fn setup_with(
    state: &str,
    tweak: impl FnOnce(&mut nhl_record_relay::Config),
) -> Env {
    let m = Arc::new(Mock::default());
    m.set_state(state);
    let up = spawn(upstream(m.clone())).await;
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(AtomicU64::new(T0));
    let mut cfg = nhl_record_relay::Config {
        cache_dir: dir.path().into(),
        web_base: up.clone(),
        stats_base: up.clone(),
        assets_base: up,
        index: Some(dir.path().join("index.html")),
        bind: "127.0.0.1:0".parse().unwrap(),
        rate_burst: 1000,
        rate_per_sec: 1000.0,
    };
    tweak(&mut cfg);
    let relay =
        spawn(nhl_record_relay::relay_with_clock(cfg, clock.clone())).await;
    Env {
        relay,
        m,
        dir,
        clock,
    }
}

#[tokio::test]
async fn game_is_one_combined_body_from_pbp_and_shifts() {
    let e = setup("LIVE").await;
    let r = fetch(format!("{}/v1/game/{GAME}", e.relay)).await.unwrap();
    assert_eq!(r.status(), 200);
    assert_eq!(r.headers()["content-type"], "application/json");
    assert_eq!(r.headers()["cache-control"], "max-age=15");
    let etag = r.headers()["etag"].to_str().unwrap().to_owned();
    let body = r.bytes().await.unwrap();
    assert_eq!(etag, format!("\"{}\"", blake3::hash(&body).to_hex()));
    let v: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(v["id"], GAME.parse::<u64>().unwrap());
    assert_eq!(v["state"], "LIVE");
    assert_eq!(v["pbp"]["rev"], 0);
    assert_eq!(v["shifts"]["total"], 0);
    assert_eq!(e.m.feeds(), [1, 0, 1]);
    assert_eq!(e.rows(), 1);
    assert_eq!(e.json().await, v);
    assert_eq!(e.m.feeds(), [1, 0, 1], "not due, no boxscore");
}

#[tokio::test]
async fn matching_etag_is_304_without_body() {
    let e = setup("OFF").await;
    let url = format!("{}/v1/game/{GAME}", e.relay);
    let r = fetch(url.clone()).await.unwrap();
    let etag = r.headers()["etag"].clone();
    let c = client();
    let r = c
        .get(&url)
        .header("If-None-Match", etag.clone())
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 304);
    assert_eq!(r.headers()["etag"], etag);
    assert!(r.bytes().await.unwrap().is_empty());
    let r = c
        .get(&url)
        .header("If-None-Match", "\"stale\"")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
}

#[tokio::test]
async fn game_is_cors_open_to_any_origin() {
    let e = setup("OFF").await;
    let c = client();
    let url = format!("{}/v1/game/{GAME}", e.relay);
    for origin in [ORIGIN, "https://evil.example", "null"] {
        let r = c.get(&url).header("Origin", origin).send().await.unwrap();
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["access-control-allow-origin"], "*");
        assert_eq!(r.headers()["access-control-expose-headers"], "etag");
    }
    assert_eq!(e.m.feeds(), [1, 0, 1]);
}

#[tokio::test]
async fn failed_pbp_without_row_is_502_and_stores_nothing() {
    for feed in ["pbp", "all"] {
        let e = setup("LIVE").await;
        e.m.fail(feed);
        assert_eq!(e.get().await.0, 502, "{feed}");
        assert_eq!(e.rows(), 0, "{feed}");
    }
}

#[tokio::test]
async fn oversized_part_is_502_and_stores_nothing() {
    let e = setup("OFF").await;
    let url = format!("{}/v1/game/{OVERSIZED}", e.relay);
    assert_eq!(fetch(url).await.unwrap().status(), 502);
    assert_eq!(e.rows(), 0);
}

#[tokio::test]
async fn pbp_of_another_game_is_502_and_stores_nothing() {
    let e = setup("OFF").await;
    let url = format!("{}/v1/game/{WRONG_ID}", e.relay);
    assert_eq!(fetch(url).await.unwrap().status(), 502);
    assert_eq!(e.rows(), 0);
}

#[tokio::test]
async fn failed_part_with_row_serves_stored_row() {
    for feed in ["pbp", "all"] {
        let e = setup("LIVE").await;
        let first = e.get().await;
        e.tick(15);
        e.m.rev.store(1, Ordering::SeqCst);
        e.m.fail(feed);
        assert_eq!(e.get().await, first, "{feed}");
        assert_eq!(e.m.feeds(), [2, 0, 2], "{feed}");
    }
}

#[tokio::test]
async fn failed_shifts_without_row_serves_null_shifts_until_corrected() {
    let e = setup("OFF").await;
    e.m.fail("shifts");
    let v = e.json().await;
    assert_eq!(v["pbp"]["rev"], 0);
    assert!(v["shifts"].is_null());
    e.m.fail("");
    e.tick(59);
    e.get().await;
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(e.m.feeds(), [1, 0, 1], "retry waits 60 s");
    e.tick(1);
    e.m.rev.store(1, Ordering::SeqCst);
    e.until_rev(1).await;
    assert_eq!(e.json().await["shifts"]["total"], 0);
}

#[tokio::test]
async fn failed_shifts_with_row_keeps_stored_shifts_and_new_plays() {
    let e = setup("LIVE").await;
    e.get().await;
    e.tick(15);
    e.m.rev.store(1, Ordering::SeqCst);
    e.m.fail("shifts");
    let v = e.json().await;
    assert_eq!(v["pbp"]["rev"], 1);
    assert_eq!(v["shifts"]["total"], 0);
}

#[tokio::test]
async fn finished_game_is_served_at_once_and_corrected_behind() {
    let e = setup("OFF").await;
    let first = e.get().await;
    e.tick(600);
    e.m.rev.store(1, Ordering::SeqCst);
    e.m.delay_ms.store(300, Ordering::SeqCst);
    for _ in 0..5 {
        let t = Instant::now();
        assert_eq!(e.get().await, first);
        assert!(t.elapsed() < Duration::from_millis(250));
    }
    e.until_rev(1).await;
    assert_eq!(e.m.feeds(), [2, 0, 2], "one refresh for all opens");
}

#[tokio::test]
async fn hung_nhl_never_delays_a_stored_finished_game() {
    let e = setup("OFF").await;
    let first = e.get().await;
    e.tick(600);
    e.m.hang("all");
    let t = Instant::now();
    for _ in 0..5 {
        assert_eq!(e.get().await, first);
    }
    assert!(t.elapsed() < Duration::from_secs(1), "{:?}", t.elapsed());
    assert_eq!(e.m.feeds(), [2, 0, 2], "opens do not queue refreshes");
}

#[tokio::test]
async fn hung_shifts_give_up_after_5_s_and_the_log_names_them() {
    let (logs, _g) = Logs::start();
    let e = setup("OFF").await;
    e.m.hang("shifts");
    let t = Instant::now();
    let v = e.json().await;
    assert!(t.elapsed() < Duration::from_secs(7), "{:?}", t.elapsed());
    assert_eq!(v["pbp"]["rev"], 0);
    assert!(v["shifts"].is_null());
    let failed = logs.matching("upstream request failed");
    assert_eq!(failed.len(), 1, "{failed:?}");
    assert!(failed[0].contains("shiftcharts"), "{failed:?}");
    assert!(failed[0].contains("TimedOut"), "{failed:?}");
}

async fn prefetch(relay: &str) -> std::process::Output {
    let mut c = std::process::Command::new("bash");
    c.arg(concat!(env!("CARGO_MANIFEST_DIR"), "/prefetch_games.sh"))
        .arg("2026-10-31")
        .env("RELAY_URL", relay)
        .env("PREFETCH_PAUSE", "0")
        .env("PREFETCH_RETRY_DELAY", "1");
    tokio::task::spawn_blocking(move || c.output().unwrap())
        .await
        .unwrap()
}

#[tokio::test]
async fn prefetch_stores_the_days_finished_games_one_at_a_time() {
    let e = setup("OFF").await;
    e.m.delay_ms.store(100, Ordering::SeqCst);
    let out = prefetch(&e.relay).await;
    assert!(out.status.success(), "{out:?}");
    assert_eq!(e.rows(), 2);
    assert_eq!(e.m.feeds(), [2, 0, 2]);
    assert_eq!(e.m.peak.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn prefetch_reports_failure_and_still_tries_every_game() {
    for (feed, tries) in [("pbp", 8), ("shifts", 2)] {
        let e = setup("OFF").await;
        e.m.fail(feed);
        let out = prefetch(&e.relay).await;
        assert!(!out.status.success(), "{feed}");
        let err = String::from_utf8(out.stderr).unwrap();
        assert!(err.contains(GAME), "{feed}: {err}");
        assert!(err.contains(OTHER_GAME), "{feed}: {err}");
        assert_eq!(e.m.feeds()[0], tries, "{feed}");
    }
    let e = setup("OFF").await;
    e.m.fail("schedule");
    assert!(!prefetch(&e.relay).await.status.success());
}

#[tokio::test]
async fn concurrent_requests_share_one_upstream_fetch() {
    let e = setup("LIVE").await;
    e.m.delay_ms.store(200, Ordering::SeqCst);
    let reqs = (0..9).map(|_| {
        let url = format!("{}/v1/game/{GAME}", e.relay);
        tokio::spawn(async move { fetch(url).await.unwrap().status() })
    });
    for h in reqs.collect::<Vec<_>>() {
        assert_eq!(h.await.unwrap(), 200);
    }
    assert_eq!(e.m.feeds(), [1, 0, 1]);
}

#[tokio::test]
async fn unchanged_hash_skips_body_write() {
    let e = setup("LIVE").await;
    e.get().await;
    e.sql(
        "CREATE TABLE writes (n INTEGER);
         CREATE TRIGGER body_write AFTER UPDATE OF hash ON games
         BEGIN INSERT INTO writes VALUES (1); END;",
    );
    let writes = || -> i64 {
        e.db()
            .query_row("SELECT count(*) FROM writes", [], |r| r.get(0))
            .unwrap()
    };
    e.tick(15);
    e.get().await;
    assert_eq!(e.m.feeds(), [2, 0, 2]);
    assert_eq!(writes(), 0);
    e.tick(14);
    e.get().await;
    assert_eq!(e.m.feeds(), [2, 0, 2], "fetched_at moved on unchanged");
    e.m.rev.store(1, Ordering::SeqCst);
    e.tick(1);
    assert_eq!(e.json().await["pbp"]["rev"], 1);
    assert_eq!(writes(), 1);
}

/// Each case: state, seconds since fetch, seconds since off, refetched?
#[tokio::test]
async fn refetch_gap_follows_state() {
    let cases = [
        ("FUT", 59, None, false),
        ("FUT", 60, None, true),
        ("PRE", 59, None, false),
        ("PRE", 60, None, true),
        ("LIVE", 14, None, false),
        ("LIVE", 15, None, true),
        ("CRIT", 14, None, false),
        ("CRIT", 15, None, true),
        ("FINAL", 599, Some(DAY), false),
        ("FINAL", 600, Some(DAY), true),
        ("OFF", 600, Some(7 * DAY - 601), true),
        ("OFF", 600, Some(7 * DAY - 600), false),
        ("OFF", 4 * 3600 - 1, Some(8 * DAY), false),
        ("OFF", 4 * 3600, Some(8 * DAY), true),
    ];
    for (state, ago, off, refetched) in cases {
        let e = setup(state).await;
        e.get().await;
        if let Some(off) = off {
            e.sql(&format!("UPDATE games SET off_since = {}", T0 - off));
        }
        e.tick(ago);
        assert_eq!(e.get().await.0, 200);
        // finished games refresh after the reply
        tokio::time::sleep(Duration::from_millis(50)).await;
        let n = if refetched { 2 } else { 1 };
        assert_eq!(e.m.feeds(), [n, 0, n], "{state} {ago} {off:?}");
    }
}

#[tokio::test]
async fn off_since_is_set_on_first_close_and_kept() {
    let e = setup("LIVE").await;
    e.get().await;
    assert_eq!(e.off_since(), None);
    e.m.set_state("FINAL");
    e.tick(15);
    assert_eq!(e.json().await["state"], "FINAL");
    assert_eq!(e.off_since(), Some(T0 as i64 + 15));
    e.m.set_state("OFF");
    e.tick(600);
    e.m.rev.store(1, Ordering::SeqCst);
    e.until_rev(1).await;
    assert_eq!(e.json().await["state"], "OFF");
    assert_eq!(e.off_since(), Some(T0 as i64 + 15));
}

#[tokio::test]
async fn unknown_game_state_without_row_is_502() {
    let (logs, _g) = Logs::start();
    let e = setup("SUSP").await;
    assert_eq!(e.get().await.0, 502);
    assert_eq!(e.rows(), 0);
    let errs = logs.matching("unknown gameState");
    assert_eq!(errs.len(), 1);
    assert!(errs[0].contains("ERROR"));
    assert!(errs[0].contains(&format!("game_id={GAME}")));
    assert!(errs[0].contains("raw_state=\"SUSP\""));
}

#[tokio::test]
async fn unknown_game_state_with_row_serves_row_and_logs() {
    let (logs, _g) = Logs::start();
    let e = setup("LIVE").await;
    let first = e.get().await;
    e.m.set_state("SUSP");
    e.m.rev.store(1, Ordering::SeqCst);
    e.tick(15);
    assert_eq!(e.get().await, first);
    assert_eq!(e.m.feeds(), [2, 0, 2]);
    let errs = logs.matching("unknown gameState");
    assert_eq!(errs.len(), 1);
    assert!(errs[0].contains("ERROR"));
    assert!(errs[0].contains(&format!("game_id={GAME}")));
    assert!(errs[0].contains("raw_state=\"SUSP\""));
}

#[tokio::test]
async fn busy_database_is_503_at_once_with_game_id_logged() {
    let (logs, _g) = Logs::start();
    let e = setup("LIVE").await;
    e.get().await;
    e.tick(15);
    e.m.rev.store(1, Ordering::SeqCst);
    let holder = e.db();
    holder.execute_batch("BEGIN IMMEDIATE").unwrap();
    let t = Instant::now();
    assert_eq!(e.get().await.0, 503);
    assert!(t.elapsed() < Duration::from_secs(2), "{:?}", t.elapsed());
    assert_eq!(e.m.feeds(), [2, 0, 2]);
    let busy = logs.matching("database busy");
    assert_eq!(busy.len(), 1, "no retry");
    assert!(busy[0].contains("ERROR"));
    assert!(busy[0].contains(&format!("game_id={GAME}")));
    holder.execute_batch("COMMIT").unwrap();
    assert_eq!(e.json().await["pbp"]["rev"], 1);
}

#[tokio::test]
async fn stored_reads_proceed_while_a_writer_holds_the_db() {
    let e = setup("OFF").await;
    e.get().await;
    let holder = e.db();
    holder.execute_batch("BEGIN IMMEDIATE").unwrap();
    assert_eq!(e.get().await.0, 200);
    holder.execute_batch("COMMIT").unwrap();
}

#[tokio::test]
async fn one_game_fetch_does_not_block_another_game() {
    let e = setup("LIVE").await;
    let url = |g: &str| format!("{}/v1/game/{g}", e.relay);
    assert_eq!(fetch(url(OTHER_GAME)).await.unwrap().status(), 200);
    e.m.delay_ms.store(1000, Ordering::SeqCst);
    let slow = tokio::spawn(fetch(url(GAME)));
    tokio::time::sleep(Duration::from_millis(100)).await;
    let t = Instant::now();
    assert_eq!(fetch(url(OTHER_GAME)).await.unwrap().status(), 200);
    assert!(
        t.elapsed() < Duration::from_millis(500),
        "{:?}",
        t.elapsed()
    );
    assert!(!slow.is_finished());
    assert_eq!(slow.await.unwrap().unwrap().status(), 200);
}

#[tokio::test]
async fn concurrent_fetches_of_many_games_all_reach_the_db() {
    let e = setup("LIVE").await;
    let games: Vec<_> = (0..40)
        .map(|i| {
            let url = format!("{}/v1/game/20260201{i:02}", e.relay);
            tokio::spawn(fetch(url))
        })
        .collect();
    for g in games {
        assert_eq!(g.await.unwrap().unwrap().status(), 200);
    }
    assert_eq!(e.rows(), 40);
}

#[tokio::test]
async fn each_game_fetch_logs_one_info_line_with_game_id() {
    let (logs, _g) = Logs::start();
    let e = setup("LIVE").await;
    for _ in 0..3 {
        assert_eq!(e.get().await.0, 200);
    }
    let fetches = logs.matching("game fetch");
    assert_eq!(fetches.len(), 1, "{fetches:?}");
    assert!(fetches[0].contains("INFO"));
    assert!(fetches[0].contains(&format!("game_id={GAME}")));
    assert!(fetches[0].contains("outcome=\"changed\""));
    e.tick(15);
    e.get().await;
    let fetches = logs.matching("game fetch");
    assert_eq!(fetches.len(), 2);
    assert!(fetches[1].contains("outcome=\"unchanged\""));
}

#[tokio::test]
async fn bad_game_id_is_400_and_part_routes_are_gone() {
    let e = setup("OFF").await;
    for (p, code) in [
        ("/v1/game/12345", 400),
        ("/v1/game/2026x20224", 400),
        ("/v1/game/2008020001", 400),
        ("/v1/game/20260202240", 400),
        ("/v1/gamecenter/2026020224/play-by-play", 404),
        ("/v1/gamecenter/2026020224/boxscore", 404),
        ("/v1/shiftcharts/2026020224", 404),
        ("/v1/schedule/now", 404),
    ] {
        let r = fetch(format!("{}{p}", e.relay)).await.unwrap();
        assert_eq!(r.status(), code, "{p}");
    }
    assert_eq!(e.m.total(), 0);
}

#[tokio::test]
async fn schedule_is_proxied_and_cached() {
    let e = setup("OFF").await;
    let (relay, m) = (&e.relay, &e.m);
    let c = client();
    let url = format!("{relay}/v1/schedule/2026-10-31");
    for _ in 0..2 {
        let r = c.get(&url).header("Origin", ORIGIN).send().await.unwrap();
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["access-control-allow-origin"], "*");
        assert_eq!(r.headers()["cache-control"], "max-age=20");
        assert!(r.text().await.unwrap().contains(r#""date":"2026-10-31""#));
        until_count(e.dir.path(), "schedules", 1).await;
    }
    assert_eq!(m.total(), 1);
    e.tick(20);
    assert_eq!(c.get(&url).send().await.unwrap().status(), 200);
    assert_eq!(m.total(), 2);
    e.m.fail("schedule");
    e.tick(20);
    let r = c.get(&url).send().await.unwrap();
    assert_eq!(r.status(), 200);
    assert!(r.text().await.unwrap().contains(r#""date":"2026-10-31""#));
    assert_only_db(e.dir.path());
}

#[tokio::test]
async fn schedule_rejects_bad_dates() {
    let Env {
        relay, m, dir: _d, ..
    } = setup("OFF").await;
    for d in [
        "2026-1-31",
        "2026-13-01",
        "2026-02-29",
        "2026-04-31",
        "2026-00-10",
        "2026-10-00",
        "20261031",
        "2026-10-31x",
        "2026/10/31",
        "..%2F..%2Fx",
        "+026-10-31",
    ] {
        let r = fetch(format!("{relay}/v1/schedule/{d}")).await.unwrap();
        assert_eq!(r.status(), 404, "{d}");
    }
    assert_eq!(
        fetch(format!("{relay}/v1/schedule/2028-02-29"))
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(m.total(), 1);
}

#[tokio::test]
async fn missing_or_wrong_app_header_is_403() {
    let Env {
        relay, m, dir: _d, ..
    } = setup("OFF").await;
    let url = format!("{relay}/v1/game/2026020224");
    let c = reqwest::Client::new();
    assert_eq!(
        c.get(&url)
            .header("Origin", "null")
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let r = c
        .get(&url)
        .header(nhl_record_relay::APP_HEADER, "other")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(m.total(), 0);
}

#[tokio::test]
async fn file_origin_preflight_and_get_are_allowed() {
    let Env {
        relay,
        m: _m,
        dir: _d,
        ..
    } = setup("OFF").await;
    let url = format!("{relay}/v1/game/2026020224");
    let r = reqwest::Client::new()
        .request(reqwest::Method::OPTIONS, &url)
        .header("Origin", "null")
        .header("Access-Control-Request-Method", "GET")
        .header(
            "Access-Control-Request-Headers",
            nhl_record_relay::APP_HEADER,
        )
        .send()
        .await
        .unwrap();
    assert!(r.status().is_success());
    assert_eq!(r.headers()["access-control-allow-origin"], "*");
    assert_eq!(r.headers()["access-control-max-age"], "86400");
    let r = client()
        .get(&url)
        .header("Origin", "null")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
    assert_eq!(r.headers()["access-control-allow-origin"], "*");
}

#[tokio::test]
async fn index_is_served_without_app_header_and_reread_per_request() {
    let Env {
        relay,
        m: _m,
        dir: d,
        ..
    } = setup("OFF").await;
    let page = d.path().join("index.html");
    assert_eq!(
        reqwest::get(format!("{relay}/")).await.unwrap().status(),
        404
    );
    std::fs::write(&page, "<p>one</p>").unwrap();
    let r = reqwest::get(format!("{relay}/")).await.unwrap();
    assert_eq!(r.status(), 200);
    assert!(
        r.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/html")
    );
    assert_eq!(r.text().await.unwrap(), "<p>one</p>");
    std::fs::write(&page, "<p>two</p>").unwrap();
    assert_eq!(
        reqwest::get(format!("{relay}/"))
            .await
            .unwrap()
            .text()
            .await
            .unwrap(),
        "<p>two</p>"
    );
    // The gate still covers the data routes.
    let r = reqwest::get(format!("{relay}/v1/game/2024020001"))
        .await
        .unwrap();
    assert_eq!(r.status(), 403);
}

#[tokio::test]
async fn logo_is_ungated_cached_and_cors_enabled() {
    let Env {
        relay, m, dir: d, ..
    } = setup("OFF").await;
    for name in [
        "nhl/TOR_dark.svg",
        "nhl/BOS_20082009-20222023_light.svg",
        "nhl/WSH_secondary_light.svg",
        "ntl/CAN_20242025-20242025_light.svg",
        "exhib/MKN_light.svg",
    ] {
        let r = reqwest::Client::new()
            .get(format!("{relay}/logo/{name}"))
            .header("origin", "null")
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 200, "{name}");
        assert_eq!(r.headers()["content-type"], "image/svg+xml");
        assert_eq!(r.headers()["content-security-policy"], "sandbox");
        assert_eq!(r.headers()["access-control-allow-origin"], "*");
        let file = name.rsplit('/').next().unwrap();
        assert_eq!(r.text().await.unwrap(), format!("<svg id=\"{file}\"/>"));
    }
    until_count(d.path(), "logos", 5).await;
    let again = reqwest::get(format!("{relay}/logo/nhl/TOR_dark.svg"))
        .await
        .unwrap();
    assert_eq!(again.status(), 200);
    assert_eq!(m.total(), 5);
    assert_only_db(d.path());
}

#[tokio::test]
async fn logo_rejects_bad_names_and_bad_upstream_bodies() {
    let Env {
        relay, m, dir: d, ..
    } = setup("OFF").await;
    for name in [
        "nhl/tor_dark.svg",
        "nhl/TOR_dark.png",
        "nhl/TOR_blue.svg",
        "nhl/TORO_dark.svg",
        "nhl/TOR_2008-2022_dark.svg",
        "nhl/..%2Fsecret_dark.svg",
        "nhl/TOR_dark.svg%3Fx",
        "ahl/TOR_dark.svg",
        "..%2Fnhl/TOR_dark.svg",
        "TOR_dark.svg",
    ] {
        let r = reqwest::get(format!("{relay}/logo/{name}")).await.unwrap();
        assert_eq!(r.status(), 404, "{name}");
    }
    assert_eq!(m.total(), 0);
    for name in ["nhl/HTM_dark.svg", "nhl/BIG_dark.svg"] {
        let r = reqwest::get(format!("{relay}/logo/{name}")).await.unwrap();
        assert_eq!(r.status(), 502, "{name}");
        assert_eq!(count(d.path(), "logos"), 0);
        assert_only_db(d.path());
    }
}

#[tokio::test]
async fn rate_limit_is_per_client_ip() {
    let Env {
        relay,
        m: _m,
        dir: _d,
        ..
    } = setup_with("OFF", |c| {
        c.rate_burst = 3;
        c.rate_per_sec = 0.001;
    })
    .await;
    let url = format!("{relay}/v1/game/2026020224");
    let c = client();
    let get =
        |ip: &'static str| c.get(&url).header("CF-Connecting-IP", ip).send();
    for _ in 0..3 {
        assert_eq!(get("203.0.113.1").await.unwrap().status(), 200);
    }
    assert_eq!(get("203.0.113.1").await.unwrap().status(), 429);
    assert_eq!(get("203.0.113.2").await.unwrap().status(), 200);
}

#[tokio::test]
async fn no_index_means_no_root_route() {
    let Env {
        relay,
        m: _m,
        dir: d,
        ..
    } = setup_with("OFF", |c| c.index = None).await;
    std::fs::write(d.path().join("index.html"), "<p>x</p>").unwrap();
    assert_eq!(
        reqwest::get(format!("{relay}/")).await.unwrap().status(),
        404
    );
    let url = format!("{relay}/v1/game/2026020224");
    assert_eq!(
        client()
            .get(&url)
            .header("Origin", "null")
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let r = client()
        .get(&url)
        .header("Origin", ORIGIN)
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
}
