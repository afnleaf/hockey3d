# Legality of using NHL public data in hokej

Not legal advice. Research notes only.

## Short answer

1. The facts themselves (goals, times, x/y positions) are not copyrighted in the US or Canada. The NHL cannot own a score.
2. The NHL Terms of Service still say no "unauthorized" scraping and personal, non-commercial use only. That is a contract claim, not a crime, and is weak against someone who never signed in or clicked "agree".
3. Personal local fetch: very low risk. Public free hobby site: low risk, main real risk is a block or a polite letter. Caching and re-serving NHL JSON: medium. Commercial use: high, the NHL sells this data to Sportradar.
4. Header spoofing (Referer, Origin, UA) is a breach of the ToS "misrepresent the origin" clause and makes a "you knew you were not allowed" argument easier. It is probably not "hacking" under CFAA after Van Buren (GUESS).
5. No public record found of the NHL suing or sending takedowns to stats hobby projects (absence of evidence, not proof).

## Tags

- SOURCED: read this session, with URL and quote.
- CITED: well known case citation, not re-read this session. Verify before relying.
- GUESS: my inference.

## 1. NHL terms (SOURCED)

Source: https://www.nhl.com/info/terms-of-service ("Last Updated: October 29, 2025").

Who and how it binds (browsewrap, no click):
> "Your access to and use of the Services indicates your acceptance and agreement to be bound by the Terms."

Scope: covers "digital platforms, websites and online services that display or provide an authorized link to these Terms". SOURCED (2026-12-02): api-web.nhle.com, api.nhle.com and wsr.nhle.com publish no terms and link to none. GUESS: the NHL would argue they are "online services" behind nhl.com; unsettled.

Section 2, prohibited activities:
> "Engage in unauthorized spidering, scraping, or harvesting of content or information, or use any other unauthorized automated means to compile information;"

> "Impersonate any person or falsely state or otherwise misrepresent your credentials, affiliation with any person, or the origin of any information you provide;"

> "Take any action that imposes an unreasonable or disproportionately large load on our network or infrastructure;"

> "Circumvent, reverse engineer, decipher, decompile, disassemble, decrypt, or otherwise alter or interfere with ... any of the software comprising or in any way making up a part of the Services."

Section 7, use limits and redistribution:
> "You may access, use, and display the Services, but only for non-commercial, informational, personal use, without modification or alteration in any way"

> "you may not copy, reproduce, distribute, publish, enter into a database, display, perform, modify, create derivative works from, transmit, or in any way use or exploit any part of the NHL Content or the Services."

> "Certain of the NHL Content is protected under the copyright laws" (note: "certain", not all).

> "are provided for your private, non-commercial use, and you may not distribute, modify, translate, rebroadcast, transmit, perform, or create derivative works of them."

Arbitration (section 18) excludes "claims of piracy or unauthorized use of the Services", so the NHL keeps the right to sue in court for these.

No separate developer or API terms found. The API is undocumented. Community docs: https://github.com/Zmalski/NHL-API-Reference (MIT, "Unofficial reference"). SOURCED (https://cors.dev/guides/nhl-api-cors): "The NHL API sends no Access-Control-Allow-Origin header", so browsers cannot call it direct from another site; a relay is needed for a public web app.

## 2. Why forbid access to public data

- Data is sold. SOURCED: NHL and Sportradar signed a 10 year global deal, June 29 2021 (https://www.nhl.com/news/nhl-sportradar-10-year-partnership-325502590). Sportradar publishes an "NHL Betting Addendum" governing "Sportradar's license and distribution of the NHL Assets" (https://sportradar.com/nhl-betting-addendum/). Sportradar sells an NHL API (https://marketplace.sportradar.com/products/64ef56469b750f4d54d28503).
- Tracking data is the premium part. SOURCED: NHL EDGE is a "Collaboration with Sportradar offers player performance metrics from League Puck and Player Tracking system" (https://www.nhl.com/news/nhl-edge-advanced-stats-section-brings-fans-closer-to-game). GUESS: wsr.nhle.com per-goal tracking replays are closest to what Sportradar resells, so they are the most sensitive.
- Betting integrity and latency. GUESS: fast unofficial feeds let bettors beat official feeds. Leagues must show partners they protect exclusivity.
- Server load. SOURCED: the ToS load clause above. GUESS: cost is small for a single user, real for many apps polling live.
- Legal posture. GUESS: a broad clause costs nothing and gives a contract claim later. Clauses are often wider than actual enforcement.

## 3. Law

### Facts and compilations
- US, Feist v. Rural, 499 U.S. 340 (1991). CITED. Facts are not copyrightable; a compilation is protected only for original selection or arrangement, and protection is "thin".
- Canada, CCH Canadian v. Law Society of Upper Canada, 2004 SCC 13. CITED. Originality needs "skill and judgment"; mere facts are not protected.
- NBA v. Motorola, 105 F.3d 841 (2d Cir. 1997). CITED. Real time game scores and stats are facts, not copyrightable. "Hot news" misappropriation claim survives only in narrow cases (free riding on time sensitive info, direct competition, threat to the product). Pager scores did not meet it. GUESS: a 3D replay viewer does not compete with NHL feeds; a live betting feed might.
- Canada has no hot news tort. GUESS based on no known case; Canada uses passing off and breach of confidence instead, neither fits public JSON.

### Computer access (CFAA, US)
- Van Buren v. United States, 593 U.S. 374 (2021). CITED. "Exceeds authorized access" is a gates up or down test, not a purpose limit. Breaking use rules in a ToS is not by itself a CFAA crime.
- hiQ Labs v. LinkedIn, 31 F.4th 1180 (9th Cir. 2022). CITED. Scraping public pages with no login is likely not "without authorization" under CFAA. But on remand (N.D. Cal. Nov 2022) hiQ was found to breach LinkedIn's User Agreement and the case settled with hiQ paying and stopping. CITED. Lesson: CFAA weak, contract claims real.
- Meta v. Bright Data, No. 23-cv-00077-EMC (N.D. Cal. Jan 23 2024). SOURCED (https://www.govinfo.gov/content/pkg/USCOURTS-cand-3_23-cv-00077/pdf/USCOURTS-cand-3_23-cv-00077-7.pdf; summary https://www.courthousenews.com/federal-judge-rules-against-meta-in-data-scraping-case): "Bright Data could not violate Meta's terms of service if it was not a user of Meta's services". Bloomberg Law summary: "Terms of service agreements don't stop logged-out scraping" (https://news.bloomberglaw.com/white-collar-and-criminal-law/meta-fails-to-beat-data-firm-in-facebook-instagram-scraping-row). Meta dropped the case in Feb 2024 (https://techcrunch.com/2024/02/26/meta-drops-lawsuit-against-web-scraping-firm-bright-data-that-sold-millions-of-instagram-records). Caveat: a district court ruling, tied to Meta's specific wording; NHL wording ("Your access ... indicates your acceptance") is drafted to bind visitors, not only account holders.

### Browsewrap vs clickwrap
- Nguyen v. Barnes & Noble, 763 F.3d 1171 (9th Cir. 2014). CITED. Browsewrap (terms behind a link, no click) binds only with actual or constructive notice. Clickwrap is usually enforced.
- GUESS: hokej never clicks agree. But a developer who read the ToS and wrote notes about it has actual notice, which helps the NHL. Notice is weakest for a hobby user who only hits api-web.nhle.com.
- Canada, Century 21 Canada v. Rogers Communications, 2011 BCSC 1196. CITED. A browsewrap term of use was enforced against a scraper who knew of the terms; copyright in listing text also found. This is the main Canadian scraping case and is less friendly to scrapers than US Bright Data.
- Canada criminal: Criminal Code s. 342.1 (unauthorized use of computer) and s. 430(1.1) (mischief to data). CITED. GUESS: no known use against public data scraping.

### Header spoofing (Referer, Origin, UA)
- US DMCA s. 1201 and Canada Copyright Act s. 41.1 ban circumventing a "technological protection measure" protecting a copyrighted work. CITED. GUESS: a Referer check is not a real access control (anyone can set it, it carries no secret), and the payload is mostly uncopyrightable coordinates. Weak claim, but not zero; courts have not ruled on Referer checks that I found.
- CFAA: GUESS. After Van Buren and hiQ, sending a header a browser would send is not breaking a gate. Contrast: if NHL issued tokens, keys, or IP blocks and you evaded them, risk rises sharply (Craigslist v. 3Taps, N.D. Cal. 2013, CITED: continuing after IP block and cease and desist was "without authorization").
- Contract: the "misrepresent ... the origin" clause fits header spoofing closely. GUESS: this is the clearest ToS breach in the project, and it shows intent.
- Practical: browser UA alone is common and low risk. Forged Referer/Origin is the part to stop first if a letter arrives.

## 4. What open projects do

- Zmalski/NHL-API-Reference: MIT, "Unofficial reference for the NHL API endpoints" (https://github.com/Zmalski/NHL-API-Reference). SOURCED.
- pseudo-r/Public-NHL-API: "not affiliated with or endorsed by the upstream providers and does not offer a hosted API or data service" (https://github.com/pseudo-r/Public-NHL-API). SOURCED. Note the careful "no hosted data service" wording.
- cors.dev runs a public relay for api-web.nhle.com at 600 req/min (https://cors.dev/guides/nhl-api-cors). SOURCED. Third parties already proxy openly.
- hockeyR (R), nhl-api-py (Python), MoneyPuck, Natural Stat Trick, HockeyViz: long running public sites built on NHL play-by-play. SOURCED: HockeyViz sells paid subscriptions (three levels, https://hockeyviz.com/subscribe) and runs a Patreon (https://www.patreon.com/hockeyviz). So commercial use of NHL-derived stats exists in the open. GUESS: MoneyPuck and NST revenue models not re-checked this session. UNKNOWN: whether any of these hold an NHL or Sportradar licence.
- Takedowns or suits by NHL against stat sites: none found in one search. UNKNOWN whether private letters were sent.

## 5. Risk table

| Use case | Copyright | ToS / contract | CFAA / Canada s.342.1 | Practical risk |
|---|---|---|---|---|
| (a) Personal local fetch | Very low (facts) | Low. Fits "personal, non-commercial" if not for the "unauthorized automated means" clause | Very low | Very low. Worst case IP block |
| (b) Public free hobby site, live fetch per user via relay | Low | Medium on paper (redistribution, header spoof). Weak notice for end users | Low (no gate broken) | Low. Likely outcome is a block or a letter. Many sites do this |
| (c) Caching / re-serving NHL JSON via relay or Cloudflare Worker | Low to medium. Raw JSON copy is closest to "compilation" and NHL file layout | Medium. "enter into a database", "distribute", "transmit" | Low unless NHL blocks you and you continue | Medium. Serving NHL's own JSON as an API looks like a competing feed. Serve derived data (your own format, only what the viewer needs) instead |
| (d) Commercial (ads, paid, betting) | Medium | High. Direct conflict with paid Sportradar license | Low to medium | High. Use a licensed source (Sportradar) |

GUESS for all ratings, based on sections 1 to 3.

Lower risk steps (GUESS): keep it non-commercial; cache to cut load (helps the load clause); rate limit; transform data, do not mirror raw JSON; stop forged Referer/Origin if possible; honor any block or letter at once; no NHL logos or marks.

## 6. Unknowns

- Whether api-web.nhle.com and wsr.nhle.com are "Services" under the ToS. They publish no terms and link to none (checked 2026-12-02); the NHL could still argue they are.
- Whether wsr.nhle.com tracking data is under extra Sportradar or tracking vendor terms.
- User jurisdiction (US vs Canada changes browsewrap and hot news analysis; Quebec has extra consumer rules noted in ToS).
- Any private NHL cease and desist history.
- Case citations tagged CITED were not re-read this session.

## Scope check (2026-12-02)
- robots.txt on api-web.nhle.com, api.nhle.com, wsr.nhle.com (Cloudflare managed): `User-agent: * Allow: /`, `Content-Signal: search=yes,ai-train=no,use=reference`. Blocks only AI crawlers (GPTBot, ClaudeBot, CCBot, etc.).
- nhle.com hosts publish no terms of their own. nhl.com ToS covers sites that display or link to them; the API hosts do neither.
- nhl.com ToS: New York law, AAA arbitration, claims capped at amount paid (s.13), s.2 bans scraping, automated compiling, unreasonable load, origin misrepresentation.
- Result: fetching api-web/api JSON for a hobby app has no explicit prohibition. Remaining risks: spoofed nhl.com Referer/Origin on wsr replay requests, high request volume, commercial resale, AI training (signal says no).
- Practice in the field: hockeyviz, MoneyPuck, Natural Stat Trick, hockeyR use the same public endpoints without known takedowns.

## Header test (2026-12-02, one request each)
- EDGE `api-web.nhle.com/v1/edge/team-skating-distance-detail/10/now`, plain curl, no headers: 200. EDGE needs no spoofing.
- Replay sprite `wsr.nhle.com/sprites/20262027/2026020286/ev110.json`: no headers 403; browser UA only 403; UA + nhl.com Referer + Origin 200 (241 KB). Replay access depends on claiming nhl.com origin.
- Isolated: UA + Referer alone gives 200; UA + Origin alone gives 403. The Referer header is the gate.
- Browser-direct (simulated, 2026-12-02): Referer localhost or github.io gives 403. The nhl.com 200 response has no Access-Control-Allow-Origin, so a browser on any other site cannot read it. Browser-direct fetch is not possible.
- Play-by-play (2026-12-02): https://api-web.nhle.com/v1/gamecenter/2026020286/play-by-play, bare curl, no headers: 200 (133 KB). api-web hosts open; wsr host gated on nhl.com Referer.

## wsr.nhle.com structure (2026-12-02)
- Response headers: `x-amz-bucket-region: us-east-1`, `via: ... (CloudFront)`, `server: cloudflare`. wsr is an AWS S3 bucket behind CloudFront, fronted by Cloudflare.
- `/` returns 403 XML `AccessDenied`. `/sprites/`, `/sprites/20262027/`, `/sprites/20262027/2026020286/` return 403 (2523 B "Access Denied" page). No listing. The Referer gate covers the whole host.
- GUESS: the gate is hotlink protection for NHL's own nhl.com replay player (exact rule not visible).
- The open play-by-play exposes these URLs: each goal event carries `pptReplayUrl` (e.g. `https://wsr.nhle.com/sprites/20262027/2026020286/ev110.json`). Publishing the URL is open; fetching it needs the nhl.com Referer.

## Data source summary (2026-12-02)
| Source | Host | Bare request | Spoofing needed | Status for hokej |
|---|---|---|---|---|
| Full game / play-by-play | api-web.nhle.com `/v1/gamecenter/{id}/play-by-play` | 200 | No | Usable. No explicit prohibition on host; ToS s.2 load/scraping clause is the residual risk |
| EDGE | api-web.nhle.com `/v1/edge/...` | 200 (one endpoint tested) | No | Usable, same terms as play-by-play. Other EDGE endpoints untested |
| Goal replay tracking | wsr.nhle.com `/sprites/{season}/{game}/ev{n}.json` | 403 | Yes, nhl.com Referer | Not usable on a public relay without a forged Referer, which fits ToS s.2 "misrepresent ... the origin". Browser-direct impossible (no ACAO). Personal hand-cached use only, user's risk call |

Relay rules this implies (GUESS): api-web only; low request rate; cache; serve derived data, not raw NHL JSON; non-commercial; no forged headers; pass `pptReplayUrl` through without fetching it; stop on any block or letter.

## Sportradar licence (read 2026-12-02)
Source: developer.sportradar.com master terms, updated 2026-11-13. Marketplace price page renders by JS; no price seen.
- Free trial (s.1.14, s.3): internal evaluation only. No commercial use, no publication or display in any form. Can be ended any time.
- Paid (s.2): Order Form per Property (named site or app). Data may only be displayed on those Properties. No redistribution, no derivative works of the Products, no other sites.
- History tiers (s.1.5-1.12): Core = current + 2 seasons; Expanded = current + 25; Complete = all seasons.
- NHL official data falls under the Official Media Data Addendum (s.2.8), not read.
- Must show "powered by Sportradar" (s.2.12). No logo or headshot rights (s.2.9). No betting or prediction markets without consent (s.2.1, s.2.10).
- Overage for non-real-time: $100 per 1,000 calls over the rate limit (s.4.5). Prices rise yearly by max(CPI, 5%) (s.4.2). Early termination fee = remaining term (s.7.3). Audit rights (s.4.7).
- Customer can be a person or entity (s.1.8); no rule seen that requires a company.
- Effect: a licence makes the data less free than api-web for hokej. Display is limited to named Properties; a public relay or open dataset is not allowed.

## Sportradar replays and tracking (checked 2026-12-02)
- Sportradar has no goal-replay animation product found. Its "Simulations" feature replays recorded API event feeds for integration testing; it is not a rendered animation. (Docs found by search, not opened.)
- Search snippets say Sportradar NHL tracking appears as event coordinates (coord_x/coord_y, 0-100 scale), not per-frame positions of all skaters. Not verified against a live feed.
- The NHL goal animations ("goal simulations", EDGE tracking at 10 fps) run on nhl.com gamecenter and use the wsr.nhle.com sprite files. Sportradar does not resell those sprites as far as found.
- Edgehalla (edgehalla.com/nhl/goals) shows goal replays on its own rink from the same EDGE data. Source of its data and its licence are unchecked.
- Result: a Sportradar licence does not give goal replays. Its terms (internal-only trial, named-Property use, no redistribution, no derivatives) also block a public relay. The only route to licensed replays is written permission from the NHL.

## Game video sources (for automated tracking)
Checked 2026-12-02 by web search; pages mostly blocked (The Athletic 403, sportlogiq.com TLS error), so claims below are from search snippets.

- Sportlogiq (now owned by Teamworks) says it tracks "sports broadcast video feeds" with computer vision. The Athletic (Feb 2025) says "once they have the footage" their models track players; where the footage comes from is not stated in the snippet.
- Stathletes: BDC 2025 README says tracking is broadcast-derived. Waterloo work used main-camera NHL clips. Footage source not stated.
- Hypothesis, no evidence: vendors get video from team or league clients under contract (teams hold full game video for coaching). Not confirmed.
- Streaming services (ESPN+/Disney+ subscriber agreement 17 Oct 2025, Sportsnet+, NHL.tv): personal viewing only; no DVR on ESPN+; downloads only inside the app. Ripping DRM streams is a DMCA s.1201 circumvention issue in the US (Canada: Copyright Act s.41.1). Subscriber agreements not read in full.
- Broadcast video is copyrighted by the broadcaster/league. Facts derived from it (positions, events) are not copyrightable (Feist), but how the video was obtained still matters.
- Usable now without new risk: BDC 2025/2026 broadcast-derived tracking (research, not for profit) as training/target data.
- Grey area: screen capture of a stream you pay for. Copying for personal analysis may breach the subscriber agreement; if the capture path defeats DRM (HDCP strippers, stream rippers) it is also a circumvention issue. Plain OS screen capture of DRM video often records black frames; untested.
- Unknown: how Stathletes/Sportlogiq license footage; whether NHL sells archival video to individuals; Canadian private-copying limits for this use.
