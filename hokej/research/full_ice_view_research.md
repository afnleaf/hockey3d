# Hockey full-ice view and player-position data: research report

Date of research: 2026-11-19. Every claim has a URL. [UNVERIFIED] = not confirmed by a primary source.

## 1. Public tracking data (raw player/puck xy)

### NHL EDGE (api-web.nhle.com/v1/edge/...)
- Public NHL EDGE site launched as fan-facing portal of Puck and Player Tracking. https://www.nhl.com/news/nhl-edge-launches-website-for-puck-and-player-tracking-data
- Endpoints return aggregates only (skating speed/distance, shot speed/location, zone time, leaderboards). No frame-level positions. https://rdrr.io/cran/fastRhockey/man/nhl_edge.html , https://github.com/Zmalski/NHL-API-Reference
- Endpoints are undocumented; community reference only. https://github.com/Zmalski/NHL-API-Reference

### NHL goal replay "sprites" (the one public NHL source of raw xy)
- Goal plays in the play-by-play (`api-web.nhle.com/v1/gamecenter/{game}/play-by-play`) carry `pptReplayUrl` pointing to `wsr.nhle.com/sprites/{season}/{game}/ev{event}.json`. https://github.com/eker3777/nhl-tracking-pipeline/blob/main/docs/FIELD_REFERENCE.md
- Content: per frame, every on-ice entity (puck key "1", players with playerId, sweaterNumber, team) with x, y in inches from rink corner. Same source.
- Frame rate 10 fps (0.1 s steps); clip length about 12 s (2023-24), about 14 s later, about 210 frames in OT. Same source.
- Coverage: goals plus "a handful of other replay-eligible events"; present on 396 of 19,859 plays (2.0%) in a 2024-25 sample. Seasons 2023-24 onward (pipeline profiled three seasons, ~24,000 goal sprites). Same source.
- Related endpoints `/v1/ppt-replay/goal/{game}/{event}` and `/v1/ppt-replay/{game}/{event}`. https://github.com/Zmalski/NHL-API-Reference
- Licence: no data licence; governed by NHL.com terms (see section 6). Endpoints undocumented, may change. [UNVERIFIED that NHL permits programmatic use]
- Consequence: full positions of all 12 players are publicly available only for about 14 s before each goal. Not for shots, hits, faceoffs, etc.

### Stathletes Big Data Cup (broadcast-derived tracking)
- 2025 and 2026 editions include "player tracking data generated from broadcast video", with columns: period, game clock, player/puck, team, jersey number, rink x/y in feet, puck z at goals. https://github.com/bigdatacup/Big-Data-Cup-2026 , https://github.com/bigdatacup/Big-Data-Cup-2025
- Teams anonymised ("Team A", "Team B"). Same pages.
- Licence: "Stathletes Public Data User Agreement": research may be shared publicly if not used for profit. https://raw.githubusercontent.com/bigdatacup/Big-Data-Cup-2026/main/legal.md . Earlier editions: "cannot be resold and is intended to be used for research purposes only." https://ssc.ca/en/publications/ssc-liaison/vol-36-2-2022-04/big-data-cup-2022
- Frame rate and number of games: not stated in README. [UNVERIFIED]
- Earlier NWHL tracking (2021 era) from broadcast video by Stathletes, community repo: https://github.com/the-bucketless/tracking_data
- Note: since the data is broadcast-derived, players off-screen are missing [UNVERIFIED for this dataset; inferred from the method].

### Sportlogiq / Teamworks HALO Hackathon 2026 (closest match to "all players at each event")
- "Tracking-enhanced event data from 480 games in the 2023-24 AHL season": events plus "player location data at the moment of the event". https://github.com/dwhite-teamworks/halo-hackathon-2026
- Derived from broadcast video, so "location data is not necessarily available for every player on the ice at the time of the event." Same source.
- Access: "only be shared to registered hackathon participants via email"; registration https://www.sportlogiq.com/halo-hackathon/ . Deadline was Feb 19, 2026. Whether still obtainable: [UNVERIFIED]. Licence terms not in the README.

### Other
- Kaggle: NHL datasets found are shots/players/teams, not tracking, e.g. https://www.kaggle.com/datasets/joebeachcapital/nhl-data
- SMT, Sportradar, AWS: no public raw tracking sample found [UNVERIFIED absence].

## 2. Full-ice or wide video feeds for NHL games

- No public NHL "All-22" style fixed full-ice product was found. Commentators in 2023 and Oct 2026 still ask the NHL to create one, which implies it does not exist: https://twointhebox.com/2023/10/27/its-time-for-an-nhl-all-22-product , https://medium.com/half-boards/there-is-no-good-way-to-watch-a-hockey-game-f6811950c70f (secondary sources; absence not confirmed by NHL).
- ESPN uses SkyCam aerial, on-ice skate cams, ref body cams at the Stanley Cup Final; these are cut-ins to the main show, not a separate continuous wide feed. https://smt.com/stanley-cup-final-2024-espn-aims-for-access-in-cross-continental-hockey-celebration , https://x.com/ESPNPR/status/2062707469013672003 . Whether any ESPN+/Max/Sportsnet+/Prime alternate stream is a continuous full-ice view: [UNVERIFIED], none found.
- Teams' video coaches use a separate high wide "coaches" feed in-arena [UNVERIFIED from primary source]; context on NHL video rooms: https://www.nytimes.com/athletic/4685743/2023/07/24/nhl-video-coaches , https://behindthekeyboard.substack.com/p/breaking-down-a-nhl-video-room-san (Spiideo automated multi-angle systems mentioned).
- Coaching platforms: Hudl Instat sells to clubs/pros; "has no published price", quote-based: https://hoopbrief.com/blog/hudl-instat-pricing-2026 , https://www.hudl.com/products/instat . Hudl Pro Suite for hockey targets programs: https://www.hudl.com/solutions/professional/ice-hockey . Individual purchase of NHL coaches video: none found [UNVERIFIED].
- Older McGill dataset clips are all from the broadcast "overhead camera position" (i.e. the high main camera), at 30 or 60 fps: https://github.com/grant81/hockeyTrackingDataset

## 3. Other leagues / automated cameras

- LiveBarn: fixed automated cameras at about 4,000 playing surfaces (mostly youth/amateur rinks); viewer can "toggle between auto tracking and panoramic viewing modes"; downloads of 30-second or 30-minute clips; 30-day archive. https://www.livebarn.com/features . Price Basic USD 26.95/mo, Premium USD 36.95/mo (third-party page): https://clipmygame.com/livebarn-cost . Official pricing page: https://www.livebarn.com/pricing
  - Panoramic mode is the closest public product to a fixed full-ice view. Some junior teams play in LiveBarn rinks [UNVERIFIED which].
- FloHockey (AHLTV): streams AHL, ECHL, OHL, QMJHL, USHL and 30+ more leagues, live and on demand: https://go.flohockey.tv/partner/ahl , https://ahltv.com/ , partnership announcement https://theahl.com/news/ahl-flosports-partnership-extension . These are produced broadcast feeds (one main camera at many venues) [UNVERIFIED camera layout].
- PWHL: games on TSN/RDS, Prime Video Tuesdays, others: https://www.thepwhl.com/en/where-to-watch . Produced broadcast, not fixed wide.
- Champions Hockey League: streams on IIHF.TV where no TV partner: https://www.chl.hockey/en/fans/where-to-watch
- SHL: HockeyRink dataset frames (1920x1080) come from SHL broadcast games: https://github.com/acmmmsys/2025-HockeyRink
- Hudl Focus Flex: portable team camera integrated with Hudl, sold to clubs: https://www.hudl.com/hockey-camera

## 4. Open research and code

| Resource | What | Licence | Reported accuracy |
|---|---|---|---|
| MHPTD (McGill) https://github.com/grant81/hockeyTrackingDataset | 25 NHL broadcast clips, 82,305 frames, 632,785 boxes, MOT format, identity per player; 27.5% of tracklets have no visible jersey number; 13.5% instances occluding | GPL-3.0 | dataset only |
| VIP-HTD (Waterloo) https://github.com/harshap-ai/VIP-HTD | 22 curated clips from MHPTD with corrections, MOT and per-player formats | GPL-3.0 | benchmark, see paper https://www.researchgate.net/publication/378204310_VIP-HTD_A_Public_Benchmark_for_Multi-Player_Tracking_in_Ice_Hockey |
| Multi Player Tracking with Homographic Projections (Waterloo) https://arxiv.org/abs/2405.13397 | Graph matching tracker, foot keypoints projected to rink template | paper (code not checked) | Results table row "Ours 95.4 ... 453 71.3" vs DeepSORT "94.2 ... 528 59.3"; columns appear to be MOTA, FP, FN, IDsw, IDF1 [column mapping UNVERIFIED] https://arxiv.org/html/2405.13397v1 |
| Rink-Agnostic Rink Registration (Waterloo) https://arxiv.org/abs/2401.01003 | Segmentation of rink markings + homography, generalises to non-NHL rinks via synthetic rinks | paper | Overall segmentation IoU about 78.3-78.6% on NHL validation https://arxiv.org/html/2401.01003v1 |
| HockeyRink (SimulaMet/Forzasys) https://github.com/acmmmsys/2025-HockeyRink | 661 SHL frames, 56 rink keypoints, pretrained model and demo on Hugging Face https://huggingface.co/datasets/SimulaMet-HOST/HockeyRink | MIT (repo) | see paper https://doi.org/10.1145/3712676.3718338 |
| Homography annotation tool (Waterloo) https://openjournals.uwaterloo.ca/index.php/vsl/article/download/3542/4588 | tool for labelling broadcast homographies | paper | n/a |
| Homography + player localisation demos https://github.com/MehrnazFani/Demos-Hockey-Videos-Homography-Estimation-and-Player-Localization | video demos only | n/a | n/a |
| Course project homography pipeline https://github.com/matinsaedi/hockey-homography-estimation | broadcast homography | not checked | not checked |
| Player tracking and identification in ice hockey (Vats et al.) https://sciencedirect.com/science/article/pii/S0957417422022680 | compares trackers, team ID, jersey number ID | paper (page blocked to fetch) | [UNVERIFIED] |
| nhl-tracking-pipeline https://github.com/eker3777/nhl-tracking-pipeline | scrapes NHL goal sprites into parquet | not checked | n/a |
| Jersey number pipeline (Koshkina et al., CVPRW 2024) https://github.com/mkoshkina/jersey-number-pipeline | public hockey jersey dataset + STR pipeline | not confirmed (LICENSE file not found at raw path) | 91.4% on legible hockey images https://mlanthology.org/cvprw/2024/koshkina2024cvprw-general/ |
| Multi-task jersey number recognition https://arxiv.org/abs/2108.07848 | 54,251 player boxes from 25 NHL games, 720p | paper | 89.6% accuracy (summary page https://lacuna.tiptreesystems.com/work/multi-task-learning-for-jersey-number-recognition-in-ice-hockey/wrk_f0d924a46ae9d421b32e3b82934287b3 ; primary not read) |
| Player Tracking and Identification in Ice Hockey (Vats et al.) https://arxiv.org/html/2110.03090v2 | 84 NHL broadcast clips, 30 fps, 1280x720 | paper | not extracted |

- SportsMOT: not checked for hockey content [UNVERIFIED].

## 5. How much the NHL main camera shows

- Production guide (Classic Teleproductions): "Camera 1 - Game Follow: Wide shot that will keep between around 35% of the ice in frame." https://classicteleproductions.com/2023/02/10/camera-positions-and-assignments-for-hockey/ . This is a production-company guide, not an NHL measurement.
- learn-ice-hockey.com: main camera frame "holds the puck carrier, the nearest defender and perhaps two others. The other six are off screen." https://learn-ice-hockey.com/off-the-ice/how_to_watch_hockey/ . The same site says "There is no source behind" some of its claims; treat as [UNVERIFIED].
- MHPTD gives 632,785 boxes over 82,305 frames = about 7.7 labelled players per frame in broadcast "overhead camera" shots (computed from https://github.com/grant81/hockeyTrackingDataset ; whether referees are labelled is not stated). This suggests roughly 7-8 of 12 players visible on average [INFERENCE].
- Broadcast cuts (replays, close-ups) remove the wide shot entirely at many key moments. Same learn-ice-hockey page [UNVERIFIED].

## 6. Legal notes (personal/local analysis)

- NHL.com terms: content usable "only for non-commercial, informational, personal use, without modification or alteration"; prohibits "unauthorized spidering, scraping, or harvesting"; no copying or entering "into a database" without written permission. https://www.nhl.com/info/terms-of-service . Scraping api-web.nhle.com and wsr.nhle.com sprites is therefore not clearly allowed; community tools do it widely.
- Big Data Cup: research may be shared if not for profit. https://raw.githubusercontent.com/bigdatacup/Big-Data-Cup-2026/main/legal.md
- LiveBarn: "Sportcasts are provided for your personal, non-commercial use"; no distribution or republishing without written permission; content "shall not be transferred without the written approval of LiveBarn". https://www.livebarn.com/terms-of-use . Running local detection on downloaded clips is not explicitly addressed [UNVERIFIED whether permitted].
- FloSports: terms at https://www.flosports.tv/terms-of-service (page is JS-rendered; clauses not extracted) [UNVERIFIED content].
- MHPTD, VIP-HTD: GPL-3.0 on repo; underlying NHL broadcast frames remain NHL/broadcaster copyright [INFERENCE].
- Recording broadcasts (ESPN+, Sportsnet+, etc.) for analysis: governed by each service's terms; not checked [UNVERIFIED].
- Not legal advice.

## Ranked shortlist for one person working locally

1. NHL goal sprites (wsr.nhle.com via `pptReplayUrl`). Cost: free. Coverage: all 12 players + puck, true tracking, 10 fps, about 14 s before every goal since 2023-24. Obstacle: goals only (about 2% of plays); undocumented; NHL terms forbid unauthorized scraping. https://github.com/eker3777/nhl-tracking-pipeline/blob/main/docs/FIELD_REFERENCE.md
2. Big Data Cup 2025/2026 tracking (Stathletes). Cost: free. Coverage: player and puck xy from broadcast video, anonymised teams, small game count [UNVERIFIED count]. Obstacle: not NHL, not linkable to NHL event IDs, broadcast-derived gaps, non-profit only. https://github.com/bigdatacup/Big-Data-Cup-2026
3. Sportlogiq HALO AHL data. Cost: free if registered. Coverage: 480 AHL games, player locations at each event (the requested format). Obstacle: hackathon-only distribution, may be closed; partial players per event. https://github.com/dwhite-teamworks/halo-hackathon-2026
4. LiveBarn panoramic mode. Cost: about USD 27-37/month. Coverage: fixed wide view of the whole surface at about 4,000 rinks (amateur/youth, some junior [UNVERIFIED]). Obstacle: no NHL games; low resolution per player [UNVERIFIED]; 30-min download chunks; personal non-commercial use only. https://www.livebarn.com/features
5. NHL broadcast video + own CV pipeline (MHPTD/VIP-HTD for detection, HockeyRink or rink-agnostic registration for homography, jersey-number-pipeline for ID). Cost: streaming subscription + GPU. Coverage: about 35% of ice per frame, roughly 7-8 of 12 players. Obstacle: off-screen players, camera cuts, ID switches, copyright/terms. Links in section 4.

Note: Veo Cam 3 records a 180-degree panoramic goal-to-goal view and allows MP4 download (https://www.veo.com/en-us/sport/ice-hockey), and Pixellot uses a multi-camera array covering the whole rink (https://www.pixellot.tv/sports/ice-hockey/), but footage belongs to the clubs that own the cameras; no public per-viewer panoramic access was confirmed. HockeyTech/HockeyTV uses Pixellot for junior/USHL-level streams: https://news.broadfield.com/hockeytech-and-pixellot-bring-automated-production-to-streaming-broadcasts/ (whether viewers get the panoramic feed: [UNVERIFIED]).

## Could not be confirmed

- Any continuous NHL full-ice/tactical alternate feed on ESPN+, Max, Sportsnet+, NHL.tv, Prime. None found.
- Whether individuals can buy NHL coaches' wide video (Hudl Instat, Sportlogiq, Catapult). Pricing is quote-only for organisations.
- Big Data Cup tracking frame rate and number of games.
- HALO dataset availability after the hackathon and its licence.
- Which CHL/USHL/NCAA/AHL venues use fixed panoramic cameras, and whether FloHockey/HockeyTV ever expose a panoramic view.
- SHL, Liiga, KHL, IIHF wide-camera availability (not researched in depth).
- Exact 35% coverage figure for NHL main camera from an NHL or academic source; number of players visible per frame from a primary source.
- FloSports and broadcaster terms on local analysis.
- Licences of jersey-number-pipeline and hockey-homography-estimation repos.
- SMT/Sportradar/AWS public samples.
