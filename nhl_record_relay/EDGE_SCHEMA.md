# NHL EDGE 2.0 API RELAY MIRROR
--- 

Probed 2026-11-12 against `https://api-web.nhle.com/v1`, season `20262027` regular season (20 TOR games played). Reference ids: team TOR `10` (COL `21` also checked), skater Teddy Blueger `8476927`, goalie Sergei Bobrovsky `8475683`. Raw samples: `/tmp/edge_samples/` (not in repo). Endpoint list from sportsdataverse `nhl_edge.py`; every path below was fetched unless marked UNVERIFIED.

## Path shape

`/v1/edge/{endpoint}/{ids...}/{season}/{gameType}`, or `.../now`. `gameType` `2` regular, `3` playoff.

- `/now` returns 307 to `/{currentSeason}/2` (1 redirect). Use `curl -L`. The relay should store the resolved URL, not `/now`.
- Season out of range returns 404 HTML (`team-detail/10/20202021/2`). `seasonsWithEdgeStats` lists valid seasons: `20212022` onward.
- Game type with no data returns 404 HTML (`skater-detail/8476927/20252026/3`).
- Error bodies are HTML, not JSON. Check status before parse.
- No per-game endpoint. Every payload is season-to-date for the season/gameType.

## Shared sub-objects

| name | shape | notes |
|---|---|---|
| `Unit` | `{imperial, metric}` floats | speed: mph / km/h; distance: mi / km (ratio 0.6214 checked) |
| `UnitStat` | `Unit` + `percentile` (player) or `rank` (team) + `leagueAvg: Unit` + optional `overlay` | |
| `ValStat` | `{value, percentile\|rank, leagueAvg}` | `leagueAvg` is a float, or `{value}` in `team-detail.skatingSpeed.burstsOver20` |
| `Overlay` | `player.{firstName,lastName}.default`, `gameDate` (`YYYY-MM-DD`), `awayTeam/homeTeam.{abbrev,score}`, `gameOutcome.{lastPeriodType, otPeriods?}`, `periodDescriptor.{number,periodType,maxRegulationPeriods}`, `timeInPeriod` (`mm:ss`, absent on distance maxima), `gameType` | locates a max. No gameId, no playerId |
| `GameRef` | `gameCenterLink` (`/gamecenter/tor-vs-col/2026/10/10/2026020xxx`, gameId is last segment), `gameDate`, `homeTeam/awayTeam.{abbrev, teamLogo.{light,dark}, slug}`, `playerOnHomeTeam` (player) / `isHomeTeam` (team), sometimes `gameType` | per-game row |
| `PlayerHdr` | `id, firstName/lastName` (localized `{default, cs, sk, ...}`), `birthDate, shootsCatches, sweaterNumber, position, slug, headshot, team.{abbrev, teamLogo, slug}` + skater `goals, assists, points, gamesPlayed` / goalie `wins, losses, overtimeLosses, goalsAgainstAvg, savePctg, gamesPlayed` | |
| `TeamHdr` | `id, commonName, placeNameWithPreposition, abbrev, teamLogo, slug, conference, division, wins, losses, otLosses, gamesPlayed, points` | |
| `Seasons` | `seasonsWithEdgeStats[]: {id, gameTypes[]}` | 6 entries, newest first (team-landing: oldest first) |

Enums:
- `area` (17): `Behind the Net, Beyond Red Line, Center Point, Crease, High Slot, L Circle, L Corner, L Net Side, L Point, Low Slot, Offensive Neutral Zone, Outside L, Outside R, R Circle, R Corner, R Net Side, R Point`.
- `locationCode`: `all, high, mid, long`; skater-comparison adds `high+long, high+mid, high+mid+long`.
- `strengthCode`: `all, es, pp, pk`. `position`/`positionCode` (team splits): `all, F, D`.
- Fractions are 0..1 (`0.4027567` = 40.3 %). Percentiles 0..1. Ranks 1..32. `toi` in seconds.

## Skater

| endpoint | top-level keys |
|---|---|
| `skater-detail/{playerId}` | `player: PlayerHdr`, `Seasons`, `topShotSpeed: UnitStat+Overlay`, `skatingSpeed.{speedMax: UnitStat+Overlay, burstsOver20: ValStat(leagueAvg.value)}`, `totalDistanceSkated: UnitStat`, `distanceMaxGame: UnitStat+Overlay`, `sogSummary[4]`, `sogDetails[17]`, `zoneTimeDetails` |
| `cat/edge/skater-detail/{playerId}` | same as skater-detail minus `distanceMaxGame`; some percentiles `null`. Note path prefix `cat/edge`, not `edge/cat-` (the latter 404s) |
| `skater-comparison/{playerId}` | `player, Seasons, shotSpeedDetails, skatingSpeedDetails, skatingDistanceLast10[10], skatingDistanceDetails, shotLocationDetails[17], shotLocationTotals[7], zoneTimeDetails, zoneStarts`. Raw values only (no percentile/leagueAvg except zone time) |
| `skater-shot-speed-detail/{playerId}` | `hardestShots[10]`, `shotSpeedDetails` |
| `skater-skating-speed-detail/{playerId}` | `topSkatingSpeeds[10]`, `skatingSpeedDetails` |
| `skater-skating-distance-detail/{playerId}` | `skatingDistanceLast10[10]`, `skatingDistanceDetails[4]` (by strength) |
| `skater-zone-time/{playerId}` | `zoneTimeDetails[4]` (by strength), `zoneStarts` |
| `skater-shot-location-detail/{playerId}` | `shotLocationDetails[17]`, `shotLocationTotals[4]` |
| `skater-landing` | `Seasons`, `leaders.{hardestShot, maxSkatingSpeed, totalDistanceSkated, distanceMaxGame, highDangerSOG, offensiveZoneTime, defensiveZoneTime}` each with `player` + value |

Field detail (sample Blueger):
- `sogSummary[]`: `locationCode, shots 4, goals 1, shootingPctg 0.25`, each with `*Percentile`, `*LeagueAvg`. `sogDetails[]`: `area, shots, shotsPercentile`.
- `zoneTimeDetails` (detail): `{offensive,neutral,defensive}Zone{Pctg,Percentile,LeagueAvg}`, plus `offensiveZoneEv*` (even strength). `0.376 / 0.176 / 0.447`.
- `shotSpeedDetails`: `topShotSpeed: UnitStat+Overlay` (80.96 mph), `avgShotSpeed: UnitStat` (47.39 mph), `shotAttemptsOver100, shotAttempts90To100, shotAttempts80To90, shotAttempts70To80: ValStat` (mph bins). In comparison these are bare ints.
- `hardestShots[]`: `GameRef + gameType, shotSpeed: Unit, timeInPeriod, periodDescriptor`. Top 10 shots of the season.
- `skatingSpeedDetails`: `maxSkatingSpeed: UnitStat+Overlay` (21.25 mph), `burstsOver22, bursts20To22, bursts18To20: ValStat` (counts of bursts per mph band; 0 / 18 / 121).
- `topSkatingSpeeds[]`: `GameRef + gameType, skatingSpeed: Unit, timeInPeriod, periodDescriptor`.
- `skatingDistanceLast10[]` (distance-detail): `GameRef`, `distanceSkated{All,Even,PP,PK}: Unit`, `toi{All,Even,PP,PK}` int s (963 = 16:03). Comparison variant: `distanceSkated: Unit, toi` float.
- `skatingDistanceDetails[]`: `strengthCode`, `distanceTotal, distancePer60: UnitStat`, `distanceMaxGame, distanceMaxPeriod: UnitStat+Overlay`. Season total 41.67 mi.
- `zoneTimeDetails[]` (zone-time): `strengthCode` + zone `Pctg/Percentile/LeagueAvg`. `zoneStarts`: `{offensive,neutral,defensive}ZoneStartsPctg` + `...Percentile` (0.1465 / 0.4522 / 0.4013; comparison names drop `Pctg`).
- `shotLocationDetails[]`: `area, sog, goals, shootingPctg` + `*Percentile`. `shotLocationTotals[]`: same by `locationCode` + `*LeagueAvg`.

## Goalie

| endpoint | top-level keys |
|---|---|
| `goalie-detail/{playerId}` | `player: PlayerHdr`, `Seasons`, `stats.{goalsAgainstAvg, gamesAbove900, goalDifferentialPer60, goalSupportAvg, pointPctg}: ValStat`, `shotLocationSummary[4]`, `shotLocationDetails[17]` |
| `cat/edge/goalie-detail/{playerId}` | same as goalie-detail; some percentiles `null` |
| `goalie-comparison/{playerId}` | `player, Seasons, shotLocationSummary[4], shotLocationDetails[17], savePctg5v5Last10[10], savePctg5v5Details, savePctgLast10[10], savePctgDetails` (raw values) |
| `goalie-shot-location-detail/{playerId}` | `shotLocationDetails[17]`, `shotLocationTotals[4]` |
| `goalie-save-percentage-detail/{playerId}` | `savePctgLast10[10]`, `savePctgDetails.{gamesAbove900, pctgGamesAbove900}: ValStat` |
| `goalie-5v5-detail/{playerId}` | `savePctg5v5Last10[10]`, `savePctg5v5Details.{savePctg, savePctgClose, shots, shotsPer60}: ValStat` |
| `goalie-landing` | `Seasons`, `minimumGamesPlayed` (6), `leaders.{highDangerSavePctg, highDangerSaves, highDangerGoalsAgainst, savePctg5v5, gamesAbove900}` |

Field detail (sample Bobrovsky):
- `stats.gamesAbove900.value` is a fraction (0.3846), not a count, despite the name. The count is `savePctgDetails.gamesAbove900.value` (5).
- Shot location rows: `area|locationCode, shotsAgainst, saves, goalsAgainst, savePctg` + `*Percentile`; totals add `*LeagueAvg`. `mid`: 98 SA, 86 SV, 12 GA, 0.8776.
- `savePctgLast10[]` / `savePctg5v5Last10[]`: `GameRef + savePctg` per game. No shots/saves counts per game.
- `savePctg5v5Details.shots.value` 297 (season 5v5 shots against).

## Team

| endpoint | top-level keys |
|---|---|
| `team-detail/{teamId}` | `team: TeamHdr`, `Seasons`, `shotSpeed.{shotAttemptsOver90: {value,rank}, topShotSpeed: UnitStat+Overlay}`, `skatingSpeed.{burstsOver22: {value,rank}, burstsOver20: {value,rank,leagueAvg.value}, speedMax: UnitStat+Overlay}`, `distanceSkated.total: UnitStat`, `sogSummary[4]`, `sogDetails[17]`, `zoneTimeDetails` |
| `team-comparison/{teamId}` | `team, Seasons, shotSpeedDetails, skatingSpeedDetails, skatingDistanceLast10[10], skatingDistanceDetails, shotLocationDetails[17], shotLocationTotals[4], zoneTimeDetails, shotDifferential` (raw values) |
| `team-shot-speed-detail/{teamId}` | `hardestShots[10]` (+`player.{id,firstName,lastName,slug}`, `isHomeTeam`), `shotSpeedDetails[3]` by `position` all/D/F |
| `team-skating-speed-detail/{teamId}` | `topSkatingSpeeds[10]` (+`player`), `skatingSpeedDetails[3]` by `positionCode` |
| `team-skating-distance-detail/{teamId}` | `skatingDistanceLast10[10]` (`isHomeTeam`, `toi*` summed over skaters, 17280 s), `skatingDistanceDetails[12]` by `strengthCode` x `positionCode` |
| `team-zone-time-details/{teamId}` | `zoneTimeDetails[4]` by strength (`*Pctg, *Rank, *LeagueAvg`), `shotDifferential.{shotAttemptDifferential -1.45, sogDifferential 0.152, *Rank}` |
| `team-shot-location-detail/{teamId}` | `shotLocationDetails[17]` (`sog, goals, shootingPctg` + `*Rank`), `shotLocationTotals[12]` by `locationCode` x `position` (+`*LeagueAvg`) |
| `team-landing` | `Seasons`, `leaders.{shotAttemptsOver90, burstsOver22, distancePer60, highDangerSOG, offensiveZoneTime, neutralZoneTime, defensiveZoneTime}` each with `team: TeamHdr` + value |

Team objects use `rank` where player objects use `percentile`. Sample TOR: top shot 99.32 mph (rank 4), speedMax 23.70 mph, bursts over 20 mph 499, distance 895.5 mi, OZ 40.3 %, `shotAttemptsOver90` 24 (rank 1). Team shot-speed detail `position` uses key `position`; skating-speed uses `positionCode`.

## Top-10

All return a bare JSON array of 10 rows with `player` (PlayerHdr subset) or `team`. Verified parameter values in brackets; other values not explored.

| endpoint | row fields |
|---|---|
| `skater-speed-top-10/{positions}/{sortBy}` [`all`/`F`/`defense`, `max`] | `maxSpeed: Unit+Overlay, burstsOver22, bursts20To22, bursts18To20` |
| `skater-distance-top-10/{positions}/{strength}/{sortBy}` [`all/all/total`] | `distanceTotal, distancePer60: Unit`, `distanceMaxPerGame, distanceMaxPerPeriod: Unit+Overlay` |
| `skater-shot-speed-top-10/{positions}/{sortBy}` [`all/max`] | `hardestShot: Unit+Overlay`, `shotAttempts*` bins |
| `skater-shot-location-top-10/{position}/{category}/{sortBy}` [`all/sog/all`] | `all, highDanger, midRange, longRange` (ints). Library example `forwards/shots/points` 404s |
| `skater-zone-time-top-10/{positions}/{strength}/{sortBy}` [`all/all/offensive`] | `offensiveZoneTime, neutralZoneTime, defensiveZoneTime` fractions |
| `goalie-5v5-top-10/{sortBy}` [`save-pctg`] | `savePctg, savePctgClose, shots, shotsPer60` |
| `goalie-shot-location-top-10/{sortBy}/{category}` [`save-pctg/all`, `save-pctg/high`, `saves/all`] | `all, highDanger, midRange, longRange` (values of sortBy). Segment order is the reverse of the library docstring |
| `goalie-edge-save-pctg-top-10/{sortBy}` | FAILED: route exists (`/now` redirects) but every value tried 404s (`points, save-pctg, savePctg, games-above-900, pctg-games-above-900, gamesAbove900, ...`). UNVERIFIED |
| `team-skating-speed-top-10/{positions}/{sortBy}` [`all/max`] | `maxSkatingSpeed: Unit+Overlay, bursts*` |
| `team-skating-distance-top-10/{positions}/{strength}/{sortBy}` [`all/all/total`] | as skater distance top-10 |
| `team-shot-speed-top-10/{positions}/{sortBy}` [`all/max`] | as skater shot-speed top-10 |
| `team-shot-location-top-10/{position}/{category}/{sortBy}` [`all/sog/all`] | `all, highDanger, midRange, longRange` |
| `team-zone-time-top-10/{strength}/{sortBy}` [`all/offensive`] | zone time fractions |

Endpoint count: 35 in the library list plus `team-comparison` (not in the library; found by probe) = 36. 35 return data; `goalie-edge-save-pctg-top-10` is not resolved.

## Aggregation semantics (for per-game derivation)

EDGE gives season-to-date values. Per-game values come either from a `Last10` / top-10 list (direct) or from diffing daily snapshots (derived). A snapshot diff is clean only when exactly one game is played between snapshots; the relay must key snapshots by the games in `player.gamesPlayed` / `team.gamesPlayed`, not by date.

- Direct per-game data (no diff needed): `skatingDistanceLast10` (distance + toi by strength, last 10 games only), `savePctgLast10`, `savePctg5v5Last10` (save % only, no counts), `hardestShots` and `topSkatingSpeeds` (top 10 events of the season with game, period, time).
- Sums (diffable): `goals, assists, points, gamesPlayed`, `sog/shots/goals` per `area` and `locationCode`, goalie `shotsAgainst/saves/goalsAgainst` per area, `bursts*` and `burstsOver20/22`, `shotAttempts*` speed bins, `shotAttemptsOver90`, `distanceTotal` / `totalDistanceSkated` / `distanceSkated.total`, `savePctg5v5Details.shots`, `savePctgDetails.gamesAbove900` (count), team `wins/losses/otLosses/points`.
- Ratios (diff needs the weight): `shootingPctg` (weight `sog`), `savePctg` (weight `shotsAgainst`, or 5v5 `shots`), zone `*Pctg` and `zoneStarts` (weight is zone time / faceoffs, NOT exposed; per-game zone time cannot be derived exactly), `distancePer60` (weight toi; toi only via Last10), `avgShotSpeed` (weight shot attempts, only binned counts >= 70 mph exposed, so not exactly derivable), `goalsAgainstAvg, goalSupportAvg, goalDifferentialPer60, pointPctg, pctgGamesAbove900, savePctgClose, shotsPer60, shotAttemptDifferential, sogDifferential`.
- Maxima (not diffable; carry source): `topShotSpeed`, `speedMax`/`maxSkatingSpeed`, `distanceMaxGame`, `distanceMaxPeriod`, top-10 `maxSpeed/hardestShot/distanceMaxPer*`. `overlay` gives game date, teams, period, time; map to gameId via schedule (date + teams) since overlay has no gameId. A per-game max is only known when that game sets a new season max, or from `hardestShots`/`topSkatingSpeeds` if it reaches the season top 10.
- League context (recomputed by NHL each day, not per-game): `percentile`, `rank`, `leagueAvg`, `*LeagueAvg`, `*Rank`, landing `leaders`, all top-10 lists. Store as snapshot-at-date; never diff.

# Team vs team (EDGE, verified 2026-11-12)

## Endpoints used
- `GET /v1/edge/team-skating-distance-detail/{teamId}/now` (TOR 10, COL 21). 200. Samples: `/tmp/edge_samples/tsd_10.json`, `tsd_21.json`.
- Cross-check: `GET /v1/gamecenter/2026020286/boxscore` -> COL 6 @ TOR 3, `gameState` OFF.

## Game reference shape
No `gameId` field exists. Each row of `skatingDistanceLast10[]` (and `hardestShots[]`, `topSkatingSpeeds[]`) carries:
- `gameCenterLink`: `/gamecenter/col-vs-tor/2026/11/10/2026020286`. gameId = last path segment. Away/home abbrevs in slug (`{away}-vs-{home}`).
- `gameDate` `"2026-11-10"`, `isHomeTeam` (bool, for the queried team).
- `homeTeam` / `awayTeam`: `commonName.default`, `placeNameWithPreposition`, `teamLogo` only. No team id, no abbrev. Opponent = the other side.

## 2026020286 (COL @ TOR, 2026-11-10), per team
TOI in seconds, distance in miles (`.imperial`; `.metric` = km).

| field | TOR (10) | COL (21) |
|---|---|---|
| isHomeTeam | true | false |
| toiAll | 17770 | 17914 |
| distanceSkatedAll.imperial | 45.5160 (metric 73.2508) | 47.6513 |
| toiEven / distanceSkatedEven | 16210 / 41.8495 | 16234 / 43.5717 |
| toiPP / distanceSkatedPP | 600 / 1.5151 | 1200 / 2.9615 |
| toiPK / distanceSkatedPK | 960 / 2.1514 | 480 / 1.1180 |

Consistency: opponent PP/PK do not mirror (TOR toiPP 600 vs COL toiPK 480; COL toiPP 1200 vs TOR toiPK 960). toiAll / 5 = 3554 s, near 3600, so toi appears to be summed skater-seconds per strength state; 4v5 and 5v4 counts differ by side [INFERENCE]. Fields are `null` when a team had no PP or PK (e.g. TOR 2026020279 toiPP null).

## Presence
- 2026020286: present in both TOR and COL last-10 (index 0).
- 2026020080 (TOR@COL, 2026-10-10): absent from both. Oldest rows: TOR 2026020145 (2026-10-20), COL 2026020142 (2026-10-20). Rolled off.

## Other team endpoints with per-game refs
- `team-skating-distance-detail`: `skatingDistanceLast10[]` (the only per-game team totals).
- `team-comparison`: embeds the same `skatingDistanceLast10[]`. `shotDifferential` is season-level only: `{shotAttemptDifferential: -1.45, sogDifferential: 0.152381}`, no game or opponent.
- `team-shot-speed-detail`: `hardestShots[]` have `gameCenterLink`, `gameDate`, `isHomeTeam`, player, `shotSpeed`, period/time. Event-level, not team totals.
- `team-skating-speed-detail`: `topSkatingSpeeds[]` same shape (player bursts).
- `team-detail`, `team-shot-location-detail`, `team-zone-time-details`, `team-landing`: no game refs.
No head-to-head / opponent-filtered field found in any team endpoint.

## Backfill
- `/{teamId}/{season}/{gameType}` works: `20262027/2` -> 200, same as `now`; `20252026/2` -> 200, last-10 ends 2026-04-15 (final 10 of that season only).
- `now?date=2026-10-15` -> 200, query ignored (same data as now).
- `/{teamId}/2026-10-15` -> 404.
So no date-addressable history. Per-game values exist only for the latest 10 games per team per season. 2026020080 cannot be recovered from EDGE.

## Going forward: snapshot method
1. Poll `team-skating-distance-detail/{id}/now` daily for all 32 teams (or at least after each final game); store rows keyed by (teamId, gameId from `gameCenterLink`). 10-row window covers ~3 weeks, so daily polling never misses a game. Matchups = rows where both teams have the same gameId.
2. Season-aggregate endpoints (team-detail, zone time, shot location, etc.): store daily snapshot with `gamesPlayed`; when `gamesPlayed` increments by exactly 1, diff = that game's value.
- Diff works for sums/counts (shot counts by location, totals, distance sums).
- Diff does not work for percentages, per-game averages, rates, percentiles, ranks, or season maxes (max only shows if the new game set a new max). Averages can be recovered only if the denominator is also exposed [INFERENCE].
- If two games land between snapshots (`gamesPlayed` +2), the diff is unattributable.

## Risks
- Unofficial, undocumented API; shapes and paths can change without notice.
- Last-10 window rolls off; missed polls lose data permanently.
- NHL corrects stats after the fact; snapshot diffs may absorb corrections into the wrong game. Re-read last-10 rows and overwrite on change.
- Opponent identity is by name/slug only; map slug abbrevs to team ids.

## Verified vs unverified
- Verified (HTTP 200, values above): per-game rows for both teams, presence/absence, backfill paths and status codes, boxscore result.
- Unverified: exact meaning of toi fields (skater-seconds assumed); whether season-aggregate diffs match per-game truth; correction timing.
