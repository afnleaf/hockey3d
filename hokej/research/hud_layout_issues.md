# HUD layout issues
Status: open. This document records problems only. It proposes no fix.

## Scope
The in-game HUD over the three.js arena: scoreboard, top button rows, event list, icon key, shifts panel, timeline. The game picker is out of scope.

## How the evidence was collected
- Game: DET at BOS, 2026020464, scrubbed to P2 13:02 (power play active, partial shot pressure).
- Browser: headless WebKit against the local relay (`serve_local.sh`), build of 2026-12-07.
- Viewports: the top six screen sizes per device class from StatCounter, October 2026 (https://gs.statcounter.com/screen-resolution-stats). Desktop heights reduced by about 110px and tablet heights by about 70px for browser chrome. Phones use the full reported screen.
- Review: three agents read the screenshots and listed defects; the high-severity items were checked by eye against the images. Pixel positions in the agent notes are estimates from downscaled images.
- Screenshots: `/tmp/hokej_viewports/<device>_<w>x<h>.webp`. This is a temporary directory; they are lost on reboot.
- Extra evidence: user screenshots of a phone in portrait (375x815, SJS at PIT, events, shifts and key sheets) and in landscape (813x377).

| Class | Viewports captured |
| --- | --- |
| Desktop | 1920x970, 1536x754, 1366x658, 1280x610, 800x490, 2560x1330 |
| Tablet | 1280x730, 800x1210, 768x954, 820x1110, 810x1010, 601x937 |
| Phone portrait | 414x896, 360x800, 384x832, 390x844, 393x873, 360x780 |
| Phone landscape | 813x377 (user screenshot only) |

Not captured: phone landscape at the common sizes (812x375, 844x390, 896x414), desktop zoom levels, real device browsers.

## Layout model as it is now
Known from `hud.js`, `timeline.js`, `shifts.js`:
- One breakpoint, `NARROW = 600`, on width only. At 600px and wider the desktop layout applies; below it the phone layout applies.
- Desktop: each panel is `position: fixed` and places itself.
  - Event list: top-left, `top: max(20% - 9em, 64px)`, 12 rows (`RECENT_COUNT`), 26px rows plus 1px gap.
  - Icon key: bottom-left, bottom edge at the timeline's live height plus two HUD gaps (`--hud-bottom-h`).
  - Shifts panel: top-right, `max-height` derived from the timeline height.
  - Timeline: bottom, 112px track plus the controls row.
  - Scoreboard: top-centre, centred by `left: 50%`, not aware of the button rows.
- Phone: event list, shifts and key are exclusive bottom sheets (`setSheet`); the events sheet drops rows that do not fit (`fitLegend`).
- Style: "clear design". Event list, shifts and timeline text have no backing, only a text shadow. The phone key sheet is the exception: it has a dark panel background.
- No panel knows the size or position of any other panel.

## Issues
Severity: high = unreadable or unusable; medium = cramped or hard to read; low = polish.

### 1. Icon key overlaps the event list (high)
- Seen at desktop 1536x754, 1366x658, 1280x610, tablet 1280x730. Clear at 1920x970 and 2560x1330, and on tall tablets.
- At 1366x658 and below, most event rows are unreadable because the two sets of text interleave.
- The two panels grow toward each other: the list down from the top, the key up from the timeline. Any viewport shorter than list + key + timeline + scoreboard collides.
- Made worse this session: larger event icons, 26px rows, the 1px row gap and the 112px timeline track all added height.
- Because both panels are clear, layering one over the other does not help; there is no surface to cover the other with.

### 2. Short desktop (800x490) is unusable (high)
- The icon key covers the top-left buttons and the first event rows.
- The play button, speed slider and "12x" sit over the event list; "12x" reads as "2x".
- The keyboard hint wraps and collides with the time readout.
- The shifts panel runs into the time readout and onto the P3 timeline markers.
- The event list and shifts panel together cover about two thirds of the width; little of the rink is visible.

### 3. Phone landscape gets the desktop layout (high)
- 813x377 is wider than 600, so the full desktop HUD renders in 377px of height.
- Observed in the user screenshot: icon key over the top-left buttons and the event list; event list over the play controls and the timeline; shifts panel over the time readout and the timeline; keyboard hint over the event list.
- Root cause known: the breakpoint tests width only.

### 4. 601px wide gets the desktop layout (high)
- Tablet 601x937.
- Top buttons cover the DET logo and letters and the BOS logo.
- The shifts panel is drawn over the player-name column of the event list.
- The time readout "P2 · 26:58 / 60:00" wraps to three lines.

### 5. Scoreboard collides with the top button rows (high at 768, medium at 800 to 820)
- The scoreboard is centred on the viewport and does not reserve space for the four left or three right buttons.
- 768x954: DET logo overlaps the stats button. 800 to 820 wide: logo touches or nearly touches it.
- The scoreboard width now varies per game since the centre column sizes to the arena name (490px for DET at BOS, 550px for WSH at CGY), so the collision width depends on the game.

### 6. Phone portrait: DET logo cut off at 360px (high)
- 360x800 and 360x780: the away logo touches or crosses the left screen edge.
- The scoreboard fills the full width with little padding at 360px.

### 7. Phone sheets are hard to read and inconsistent (medium)
- User screenshots, 375x815.
- Events sheet: clear text over the rink; rows over the white ice have poor contrast.
- Shifts sheet: clear text over the stands.
- Key sheet: dark backed panel, the only sheet with a background.
- The three sheets look like three different designs.

### 8. Timeline text wraps on tablets (medium)
- 768 to 820 wide: the time readout wraps to two lines; the keyboard hint wraps to two lines.
- The hint is desktop-only guidance (keyboard, mouse) and renders on touch tablets.

### 9. Low contrast text over the 3D scene (medium)
- Every size: keyboard hint, scoreboard date and arena line, "PP 02:00" label.
- Event list and shifts text over red and gold seating and over white ice rely on the text shadow alone.
- Worst where text crosses from stands to ice (tablets, landscape phone).

### 10. Phone timeline markers (medium)
- Gold markers on the gold BOS pressure area and red or teal markers on the away area blend into the fill.
- Count badges are about 9px and hard to read.
- At 360px adjacent markers are 2 to 3px apart.
- P1, P2, P3 labels sit tight under the marker row.

### 11. Hover tooltip on the whole timeline track (medium)
- The track carries a `title` ("Shot pressure: shots per 60 minutes...") added with the shot pressure work. It pops up over the markers on hover, visible in the landscape screenshot.

### 12. Truncation with free space (low)
- Shifts headers cut to "DET ON ICE (6) ·…" at every size although the panel has room.
- Long event-list names cut ("Brandsegg-Ny…") with free space to the right on tablets.

### 13. Large screens (low, uncertain)
- At 2560x1330 the HUD keeps its pixel sizes; text looks small relative to the scene. Uncertain because the capture was downscaled.

### 14. Minor (low)
- Phone buttons are 34px, below the common 44px touch target.
- Phone controls row: play button, track and time readout edges differ by a few pixels.
- The yellow playhead can sit exactly on a marker and merge with it (state dependent).
- Scoreboard shows "2nd 13:02" (period clock) while the timeline shows "P2 · 26:58 / 60:00" (game clock); two formats for one moment, possibly intended.

## Root causes
Known:
- Layout mode chosen by width only (issues 3, 4).
- Desktop panels position themselves independently and do not reserve space from each other (issues 1, 2, 5).
- Scoreboard centring ignores the button rows (issue 5).
- Clear text has no surface, so overlap cannot be resolved by stacking, and readability depends on the scene behind it (issues 1, 7, 9).
- Panel heights are fixed by row counts, not by the space available (issues 1, 2).

Hypotheses, not verified:
- One shared measure of free vertical space would cover issues 1, 2 and 3 together.
- The text halo alone cannot make text readable over white ice at these sizes.
- Touch tablets should not show the keyboard hint; this needs a pointer or hover media check, not width.

## Open questions
- Clear design or backed panels? This decides whether panels may overlap the rink or each other.
- Is the icon key a permanent panel or on-demand?
- On small screens, should panels cover the rink or should the 3D view shrink to leave room?
- Which panels must be visible at the same time on desktop (events and shifts together, key optional)?
- What is the minimum supported viewport (800x490 desktop, landscape phones)?
- Does layout mode follow available space (width and height), device input type, or both?
