# nhl_record_relay design

Status: proposal. Code at `9b4176b` does not follow it yet.

## Severity
Worst credible defect: AL5. The relay serves the record of the wrong game,
or an old record as new. Easy to notice and retry. Evidence: boundary and
error-path tests through HTTP in `tests/`, zero warnings under
`cargo clippy --all-targets -- -D warnings`, asserts at stage boundaries.

## Data
Output first, then input, then the middle.

| Stage | Type | Lives | Size |
|---|---|---|---|
| Request | `GameId(u32)` | stack | 4 B |
| Stored | `GameRecord`: metadata columns plus one `body` blob | SQLite row, `relay.db` | pbp 130-146 KB measured; shifts unmeasured |
| Upstream | two fetches, pbp and shifts | heap, one request | <= 2 x 8 MB |
| Output | `body` as stored: `{"id","state","pbp","shifts"}` | heap, one response | <= 2 x 8 MB |

`body` is stored and served as plain JSON. Cloudflare compresses it on the
way to the browser (Free plan: zstd, Pro: br), so the relay has no
compression code.

```rust
struct GameId(u32);                    // parsed once; 10 digits, >= 2009020000
enum GameState { Fut, Pre, Live, Crit, Final, Off }

struct GameRecord {
    id: GameId,
    state: GameState,
    fetched_at: u64,
    off_since: Option<u64>,  // first FINAL/OFF; never reset
    hash: [u8; 32],          // blake3(body); also the ETag
    body: Vec<u8>,           // full JSON, built once at fetch
}
```

Invariants (asserted):
- `record.id` equals the requested `GameId` on every read and write.
- `off_since.is_some()` once `state` has been FINAL or OFF.
- `hash == blake3(body)` on write.
- `body` holds pbp and shifts, or the record does not exist.

## Pipeline
```
GameId -> lock(GameId)
    -> Store: serve stored record, or fetch
    -> Fetch: pbp | shifts in parallel -> Option<GameRecord>
    -> Serve: the full game record as one json
```

A finished game (FINAL/OFF) is served from the store at once. If it is due,
one background fetch corrects the row for the next open. Other states fetch
before the reply. Each NHL request times out after 5 s.

A failed pbp means no new record: the stored one is served if present, else
502. Failed shifts do not block the game: the stored shifts are kept, or
`shifts` is `null`.

`prefetch_games.sh` stores the previous day's finished games, one at a time.
A systemd timer runs it at 04:00 Eastern.

- `refetch::due(&GameRecord, now) -> bool`: FUT/PRE 60 s, LIVE/CRIT 15 s,
  FINAL/OFF 600 s for 7 days after `off_since`, then 4 h; 60 s while
  `shifts` is `null`.
- `fetch(GameId, old: Option<&GameRecord>, now) -> Result<GameRecord, FetchError>`:
  joins the two parts into one JSON `body`, parses pbp `gameState`, sets
  `off_since`, hashes `body`.
- `store::put`: same hash moves only `fetched_at`.

Boxscore is not fetched. The frontend never read it, and `gameState` from a
separate request can disagree with the pbp it is stored beside. A full pbp
parse costs little: pbp measured 130-146 KB, not 8 MB.

## Route
`GET /v1/game/{id}` returns the full record. The per-part routes
(`play-by-play`, `boxscore`, `shiftcharts`) are removed; the frontend
(`app.js:294-295`) makes one request in place of two.

The body is the stored bytes, sent unchanged. Headers describe them:
`Content-Type: application/json`, `Content-Length`, `ETag` = hash,
`Cache-Control: max-age=15`. A matching `If-None-Match` gets 304, no body.

## Modules
| File | Holds | HTTP? |
|---|---|---|
| `game.rs` | `GameId`, `GameState`, `GameRecord`, `due` | no |
| `upstream.rs` | NHL URLs, `fetch` | no |
| `store.rs` | schema, one writer, read pool | no |
| `error.rs` | `RelayError` enum, one `StatusCode` mapping | mapping only |
| `http.rs` | routes, guards, rate limit, logos, schedule | yes |
| `lib.rs` | module list, `app()` | no |

## Errors
One enum, one place maps it to HTTP:

| `RelayError` | Status | Stored row? |
|---|---|---|
| `BadId` | 400 | n/a |
| `Upstream` (no row) | 502 | serve row if present |
| `UnknownState` | 502 | serve row if present, log error |
| `Busy` (SQLite) | 503 | no retry, log game id |
| `Overloaded` (inflight > 64) | 503 | n/a |
| `Storage` (IO) | 500 | n/a |

## Concurrency
- Same game: per-game lock in Rust, held across get, fetch, put. A waiter
  reads the new row. Lock entry dropped when no holder or waiter is left.
- Different games: read pool (4 connections, WAL); readers never wait on
  the writer.
- Writes: one connection behind a queue. One relay process only.

## Bounds
8 upstream requests at once, 64 in flight, 8 MB per feed, 10 000 tracked
client IPs, SQLite busy timeout 0.

## Not in scope
Schedules and logos keep the file cache. No EDGE, no replay (`LEGALITY.md`).

## Tests
`tests/` only, through HTTP against a fake NHL. One test per row of the
error table, per refetch boundary, and for same-game single flight. A test
clock is the only new public item.
