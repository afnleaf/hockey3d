// HUD shell: see-through overlay with scoreboard, icon cluster, popovers
// and the slots other modules render into (legend, shifts, timeline).
import { CAMERA_PRESETS, setCameraPreset, presetSnapshots, setStatsVisible,
    isRememberView, setRememberView } from "./scene.js";

// Touch screens get the sheet layout at any width: landscape phones lack the
// height for side panels, and tablets read better with one panel at a time.
export const PHONE_QUERY = "(max-width: 599px), (pointer: coarse)";
export const DESK_QUERY = "(min-width: 600px) and (not (pointer: coarse))";

const style = document.createElement("style");
style.textContent = `
  #hud-container {
    --hud-fg: #fff;
    --hud-dim: rgba(255, 255, 255, 0.68);
    --hud-gap: 18px;
    --hud-panel: rgba(12, 18, 26, 0.62);
    --hud-mono: 'Atkinson Hyperlegible Mono', 'SF Mono', Menlo, monospace;
    /* Halo keeps white text legible over ice, boards and yellow seats. */
    --hud-sh: 0 0 2px #000, 0 0 2px #000, 0 1px 3px rgba(0, 0, 0, 0.9),
      0 0 8px rgba(0, 0, 0, 0.55);
    position: fixed; inset: 0; pointer-events: none; z-index: 1000;
    font: 13px/1.25 'Atkinson Hyperlegible Next', -apple-system, sans-serif;
    color: var(--hud-fg); text-shadow: var(--hud-sh);
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
  .hud-el {
    pointer-events: auto; border-radius: 8px; padding: 6px 8px;
    box-sizing: border-box; transition: background 0.15s;
  }
  .hud-solid {
    background: var(--hud-panel); text-shadow: var(--hud-sh);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
  }
  .hud-btn {
    width: 34px; height: 34px; display: grid; place-items: center;
    padding: 0; background: none; color: var(--hud-fg); font: inherit;
    font-size: 17px; line-height: 1; cursor: pointer;
    border: 1.5px solid rgba(255, 255, 255, 0.75); border-radius: 8px;
    box-shadow: 0 0 4px rgba(0, 0, 0, 0.6); text-shadow: var(--hud-sh);
  }
  .hud-btn[hidden] { display: none; }
  .hud-btn svg { filter: drop-shadow(0 0 1.5px #000); }
  #hud-icons .hud-btn[aria-expanded="true"],
  #hud-icons .hud-btn[aria-pressed="true"],
  #hud-sheets .hud-btn[aria-pressed="true"] {
    background: var(--hud-panel); text-shadow: var(--hud-sh);
  }
  @media (hover: hover) {
    .hud-btn:hover { background: var(--hud-panel); text-shadow: var(--hud-sh); }
  }
  .hud-mono { font-family: var(--hud-mono); }
  .hud-num { font-variant-numeric: tabular-nums; }
  .hud-dim { color: var(--hud-dim); }
  .hud-title {
    font-size: 11px; font-weight: 600; letter-spacing: 0.06em;
    text-transform: uppercase; color: var(--hud-dim); margin: 0 0 6px;
  }
  .hud-sw {
    display: inline-block; flex: none; width: 10px; height: 10px;
    border-radius: 50%; vertical-align: -1px;
    box-shadow: 0 0 0 1.5px #fff, 0 0 4px #000;
  }

  #scoreboard {
    position: absolute; top: var(--hud-gap); left: 50%;
    transform: translateX(-50%); display: grid;
    grid-template-columns: 56px minmax(52px, auto) minmax(36px, auto)
      minmax(150px, max-content) minmax(36px, auto) minmax(52px, auto) 56px;
    align-items: center; justify-items: center; column-gap: 6px;
    font-weight: 700; white-space: nowrap; cursor: default;
  }
  #scoreboard .logo { width: 56px; height: 56px; object-fit: contain; }
  #scoreboard .abbrev { font-size: 22px; letter-spacing: 0.5px;
    /* Transparent top mirrors the colour bar so the letters centre on the row. */
    padding: 2px 0; border-top: 4px solid transparent;
    border-bottom: 4px solid transparent; }
  #scoreboard .score { font: 700 30px var(--hud-mono);
    font-variant-numeric: tabular-nums; text-align: center; }
  #scoreboard .status { text-align: center; font-size: 17px; line-height: 1.1;
    font-variant-numeric: tabular-nums; }
  #scoreboard .sub { font-size: 13px; font-weight: 500; color: var(--hud-dim);
    margin-top: 2px; }
  #scoreboard .sog { display: grid; grid-template-columns: 3ch auto 3ch;
    column-gap: 4px; justify-content: center; font-size: 15px;
    font-weight: 700; color: var(--hud-fg); }
  #scoreboard .sog .a { text-align: right; }
  #scoreboard .sog .h { text-align: left; }
  #scoreboard .team { position: relative; display: flex; flex-direction: column;
    align-items: center; }
  /* Out of flow so the abbreviation centres on the logo and score row. */
  #scoreboard .pp { position: absolute; top: 100%; left: 50%; transform: translateX(-50%);
    height: 14px; line-height: 14px;
    margin-top: 3px; font-size: 10px; font-weight: 700; color: #fff; }

  #hud-icons {
    position: absolute; top: var(--hud-gap); left: var(--hud-gap);
    display: flex; gap: 6px; pointer-events: auto;
  }
  .hud-popover {
    position: absolute; top: calc(var(--hud-gap) + 42px); left: var(--hud-gap);
    z-index: 1; padding: 10px 12px; max-width: calc(100% - 2 * var(--hud-gap));
    width: max-content; overflow: auto;
    max-height: calc(100% - 3 * var(--hud-gap) - 42px - var(--hud-bottom-h, 150px));
  }
  .hud-popover[hidden], #camera-popover[hidden], #info-popover[hidden] { display: none; }
  #info-popover { left: auto; right: var(--hud-gap); display: flex;
    flex-direction: column; gap: 10px 24px; }
  #info-popover .info-grid { display: grid; gap: 4px 14px;
    grid-template-columns: max-content max-content; }
  @media (max-height: 500px) {
    #info-popover { flex-direction: row; align-items: flex-start;
      left: var(--hud-gap); width: calc(100% - 2 * var(--hud-gap));
      box-sizing: border-box; z-index: 5;
      max-height: calc(100% - 3 * var(--hud-gap) - 42px
        - var(--hud-bottom-h, 150px) + 38px); }
    #info-popover section:last-child { flex: 1; min-width: 0; }
    #info-popover section:last-child .info-text { max-width: none; }
  }
  #info-popover kbd { font: inherit; font-weight: 700; }
  #info-popover .info-text { max-width: 34ch; margin: 0 0 6px; }
  #info-events .key-row { display: flex; align-items: center; gap: 6px;
    white-space: nowrap; }
  #camera-popover {
    display: grid; grid-template-columns: repeat(2, 160px); gap: 8px;
    padding: 8px;
  }
  #camera-popover button {
    padding: 0; border: 2px solid transparent; border-radius: 4px;
    background: none; color: inherit; font: inherit; font-size: 12px;
    cursor: pointer; text-align: left;
  }
  #camera-popover button:hover, #camera-popover button:focus-visible {
    border-color: var(--hud-dim); }
  #camera-popover img { display: block; width: 100%; aspect-ratio: 16 / 9;
    background: #333; }
  #camera-popover span { display: block; padding: 2px 4px; }
  #camera-popover #camera-remember { grid-column: 1 / -1; padding: 4px 0;
    border-color: var(--hud-dim); text-align: center; }
  #camera-remember[aria-pressed="true"] { background: rgba(255, 255, 255, 0.15); }

  #hud-bottom {
    position: absolute; left: var(--hud-gap); right: var(--hud-gap);
    bottom: 10px; display: flex; flex-direction: column; gap: 6px;
  }
  #legend, #shifts { --panel-top: calc(var(--hud-gap) + 42px); }
  #legend {
    position: fixed; left: var(--hud-gap); top: var(--panel-top); width: 340px;
    pointer-events: none; padding-left: 0; padding-top: 0; overflow: hidden;
    max-height: calc(100% - 3 * var(--hud-gap) - 42px - var(--hud-bottom-h, 150px));
  }
  #legend .row.unfit { display: none; }
  #legend .row {
    display: grid;
    grid-template-columns: 34px 28px 20px 68px 2ch minmax(0, 1fr);
    gap: 4px; align-items: center; padding: 2px 0; opacity: 0.8;
  }
  .ev-logo { width: 24px; height: 24px; object-fit: contain; }
  #legend .ev-logo { width: 28px; height: 28px; margin: -6px 0; }
  #ev-peek { display: none; }
  #legend .num { text-align: right; }
  #legend .row:first-child { font-size: 15px; font-weight: 700; opacity: 1; }
  /* The newest time stays at row size so every time fits one column width. */
  #legend .row:first-child > :first-child { font-size: 12px; }
  #legend .what { white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis; }
  #shifts {
    position: fixed; right: var(--hud-gap); top: var(--panel-top); width: 300px;
    max-height: calc(100% - var(--panel-top)
      - var(--hud-bottom-h, 150px) - 2 * var(--hud-gap));
  }
  #shifts .sh-strip { display: none; }

  #hud-sheets { display: flex; gap: 6px; position: absolute; top: 18px;
    right: var(--hud-gap); pointer-events: auto; }
  @media ${DESK_QUERY} {
    #hud-container.hide-events #legend, #hud-container.hide-shifts #shifts { display: none; }
    #shifts { font-size: 14px; }
    #legend { --icon-px: 20px; }
    #legend .row { grid-template-columns: 40px 32px 26px 80px 2ch minmax(0, 1fr);
      gap: 4px; padding: 0; margin-bottom: 1px; }
    #legend { font-size: 14px; }
    #legend .row:first-child { font-size: 16px; }
    #legend .row:first-child > :first-child { font-size: 14px; }
    #legend .ev-logo { width: 32px; height: 32px; margin: -3px 0; }
  }
  #hud-sheets .sheet-btn { display: flex; align-items: center;
    justify-content: center; }
  @media ${PHONE_QUERY} {
    #hud-container { --hud-gap: 10px; }
    #scoreboard { top: var(--hud-gap); column-gap: 5px;
      grid-template-columns: 36px 46px 34px 110px 34px 46px 36px; }
    #scoreboard .logo { width: 36px; height: 36px; }
    #scoreboard .abbrev { font-size: 17px; }
    #scoreboard .score { font-size: 24px; }
    #scoreboard .status { font-size: 13px; }
    #scoreboard .sog { display: none; }
    #legend, #shifts, #ev-peek { display: none; }
    #hud-sheets { display: flex; flex-direction: column; gap: 6px;
      position: absolute; top: 72px; right: var(--hud-gap); pointer-events: auto; }
    #hud-container.sheet-events #legend,
    #hud-container.sheet-shifts #shifts {
      display: block; overflow: hidden;
      max-height: var(--sheet-max, 0px);
      background: none; border-radius: 10px;
      padding: 8px var(--hud-gap); pointer-events: none; }
    #hud-container.sheet-events #legend { padding: 0 var(--hud-gap) 0 0;
      height: var(--sheet-max, 0px); }
    #hud-container.sheet-shifts #shifts { padding: 0;
      height: var(--sheet-max, 0px); }
    #hud-container.sheet-events #legend .row:nth-child(n+4) { display: grid; }
    #hud-container.sheet-events #legend .row.unfit { display: none; }
    #hud-container.sheet-shifts #shifts .sh-strip { display: none; }
    #hud-container.sheet-shifts #shifts .sh-table { display: table; }
    #hud-container.sheet-shifts #shifts .sh-cols { display: grid;
      grid-template-columns: 1fr 1fr; column-gap: 8px; }
    #shifts .sh-cols td:nth-child(3), #shifts .sh-long { display: none; }
    #shifts .sh-cols td { padding: 1px 2px; }
    #shifts .sh-cols > :first-child td:first-child { padding-left: 0; }
    #shifts .sh-cols > :last-child td:nth-child(2) { padding-right: 0; }
    #ev-peek.show { display: block; position: fixed; left: var(--hud-gap);
      right: var(--hud-gap); bottom: 124px; padding: 6px 10px 6px 0; font-size: 12px;
      background: none; border-radius: 8px; pointer-events: none; }
    #ev-peek .row { display: grid; gap: 4px; align-items: center;
      grid-template-columns: 34px 28px 20px 68px 2ch minmax(0, 1fr); }
    #ev-peek .ev-logo { width: 28px; height: 28px; object-fit: contain;
      margin: -4px 0; }
    #ev-peek .num { text-align: right; }
    #ev-peek .what { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #hud-container.sheet-events #ev-peek { display: none; }
    #ev-peek.show { z-index: 2; }
    #hud-icons { top: 72px; flex-direction: column; }
    #game-info { display: none; }
    .hud-popover { top: 72px; left: 54px;
      max-width: calc(100% - 54px - var(--hud-gap)); }
    #info-popover { right: 54px; }
    #camera-popover { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    #legend, #shifts { position: static; width: auto; }
    #legend { font-size: 12px; }
    #legend .row:first-child { font-size: 13px; }
    #legend .row:nth-child(n+4) { display: none; }
    #shifts { font-size: 11px; max-height: none; overflow: visible; }
    #shifts .sh-strip { display: block; cursor: pointer; }
    #shifts .sh-table { display: none; }
    #shifts.open .sh-table { display: table; margin-top: 6px; }
    #shifts.open { max-height: 50vh; overflow: auto; }
  }
  @media (pointer: coarse) and (max-height: 500px) {
    #hud-icons, #hud-sheets { top: var(--hud-gap); flex-direction: row; }
    .hud-popover { top: calc(var(--hud-gap) + 42px); left: var(--hud-gap); }
    #info-popover { right: var(--hud-gap); }
    #shifts .sh-cols td:nth-child(3) { display: table-cell; }
    #shifts .sh-cols > :last-child td:nth-child(2) { padding-right: 2px; }
    #shifts .sh-cols > :last-child td:nth-child(3) { padding-right: 0; }
  }
  @media (max-height: 500px) {
    #camera-popover { left: var(--hud-gap); right: var(--hud-gap);
      width: auto; max-width: none; align-items: start;
      grid-template-columns: repeat(4, minmax(0, 1fr)); z-index: 5;
      max-height: calc(100% - 2 * var(--hud-gap) - 42px); }
    #camera-popover img { object-fit: cover; }
    #camera-popover button span { white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; }
  }
`;
document.head.appendChild(style);

export const hudContainer = document.createElement("div");
hudContainer.id = "hud-container";

const scoreboard = document.createElement("div");
scoreboard.id = "scoreboard";
scoreboard.className = "hud-el";
scoreboard.innerHTML = `
  <img class="logo" alt=""><div class="team"><span class="abbrev"></span><span class="pp"></span></div>
  <span class="score"></span>
  <div class="status"><div><span class="period"></span>
    <span class="clock"></span></div>
    <div class="sub sog"><span class="a"></span><span>SOG</span><span class="h"></span></div>
  </div>
  <span class="score"></span><div class="team"><span class="abbrev"></span><span class="pp"></span></div>
  <img class="logo" alt="">`;
const logoEls = scoreboard.querySelectorAll(".logo");
const abbrevEls = scoreboard.querySelectorAll(".abbrev");
const scoreEls = scoreboard.querySelectorAll(".score");
const periodEl = scoreboard.querySelector(".period");
const clockEl = scoreboard.querySelector(".clock");
const sogEl = scoreboard.querySelector(".sog");
const sogAway = sogEl.querySelector(".a");
const sogHome = sogEl.querySelector(".h");
const ppEls = scoreboard.querySelectorAll(".pp");

const icons = document.createElement("div");
icons.id = "hud-icons";
icons.innerHTML = `
  <button class="hud-btn" id="back-to-list" title="Back to games"
    aria-label="Back to games">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 8H2M7 3 2 8l5 5"/></svg></button>
  <button class="hud-btn" id="filter-toggle" title="Event filters"
    aria-label="Event filters" aria-expanded="false">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linejoin="round">
      <path d="M1.5 2.5h13l-5 6v5l-3-1.5v-3.5z"/></svg></button>
  <button class="hud-btn" id="camera-toggle" title="Camera views (1-8)"
    aria-label="Camera views" aria-expanded="false">
    <svg width="18" height="16" viewBox="0 0 18 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linejoin="round">
      <path d="M1.5 4.5h3.5l1.5-2h5l1.5 2h3.5v9h-15z"/>
      <circle cx="9" cy="9" r="2.8"/></svg></button>
  <button class="hud-btn" id="stats-toggle" title="Debug: stats, grid, axes"
    aria-label="Debug: stats, grid, axes" aria-pressed="false">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linecap="round">
      <path d="M2 14V9M6 14V3M10 14V7M14 14V5"/></svg></button>
  <button class="hud-btn sheet-btn" id="events-sheet" aria-label="Events"
    title="Events" aria-pressed="false">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linecap="round">
      <path d="M2 3h1M2 8h1M2 13h1M6 3h8M6 8h8M6 13h8"/></svg></button>
  <button class="hud-btn sheet-btn" id="shifts-sheet" aria-label="Shifts"
    title="Shifts" aria-pressed="false">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.8" stroke-linecap="round">
      <circle cx="8" cy="9" r="5.5"/><path d="M8 9V6M6.5 1.5h3"/></svg></button>
  <button class="hud-btn sheet-btn" id="info-toggle" aria-label="Information"
    title="Information">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
      stroke="#fff" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="6.5"/>
      <path d="M8 7.2V11.5"/><circle cx="8" cy="4.8" r="0.4" fill="#fff"/></svg></button>`;
// app.js owns the navigation this button triggers.
export const backButton = icons.querySelector("#back-to-list");
const sheetIcons = document.createElement("div");
sheetIcons.id = "hud-sheets";
sheetIcons.append(icons.querySelector("#info-toggle"),
  ...icons.querySelectorAll(".sheet-btn:not(#info-toggle)"));

const gameInfo = document.createElement("div");
gameInfo.id = "game-info";
gameInfo.className = "sub";
scoreboard.querySelector(".status").append(gameInfo);

const statsToggle = icons.querySelector("#stats-toggle");
function setStatsShown(shown) {
    setStatsVisible(shown);
    statsToggle.setAttribute("aria-pressed", String(shown));
    localStorage.setItem("hokej.stats", shown ? "1" : "0");
}
setStatsShown(localStorage.getItem("hokej.stats") === "1");
statsToggle.addEventListener("click", () =>
    setStatsShown(statsToggle.getAttribute("aria-pressed") !== "true"));

const cameraPanel = document.createElement("div");
cameraPanel.id = "camera-popover";
cameraPanel.className = "hud-popover hud-el hud-solid";
cameraPanel.hidden = true;
const cameraToggle = icons.querySelector("#camera-toggle");
const presetButtons = CAMERA_PRESETS.map((p, i) => {
    const b = document.createElement("button");
    b.innerHTML = `<img alt=""><span>${i + 1}. ${p.name}</span>`;
    b.addEventListener("click", () => { setCameraPreset(i); setCameraOpen(false); });
    return b;
});
const rememberToggle = document.createElement("button");
rememberToggle.id = "camera-remember";
const showRemember = () => {
    const on = isRememberView();
    rememberToggle.setAttribute("aria-pressed", String(on));
    rememberToggle.innerHTML = `<span>Remember view: ${on ? "on" : "off"}</span>`;
};
showRemember();
rememberToggle.addEventListener("click", () => {
    setRememberView(!isRememberView());
    showRemember();
});
cameraPanel.append(rememberToggle, ...presetButtons);

function setCameraOpen(open) {
    // Snapshots on each open so they show the current game's ice logo.
    if (open) {
        setFiltersOpen(false);
        setInfoOpen(false);
        presetSnapshots().forEach((url, i) => {
            presetButtons[i].querySelector("img").src = url;
        });
    }
    cameraPanel.hidden = !open;
    cameraToggle.setAttribute("aria-expanded", String(open));
}
cameraToggle.addEventListener("click", () => setCameraOpen(cameraPanel.hidden));

// filters.js fills this popover
export const filterPanel = document.createElement("div");
filterPanel.id = "filter-popover";
filterPanel.className = "hud-popover hud-el hud-solid";
filterPanel.hidden = true;
const filterToggle = icons.querySelector("#filter-toggle");

function setFiltersOpen(open) {
    if (open) { setCameraOpen(false); setInfoOpen(false); }
    filterPanel.hidden = !open;
    filterToggle.setAttribute("aria-expanded", String(open));
}
filterToggle.addEventListener("click", () => setFiltersOpen(filterPanel.hidden));
const infoPanel = document.createElement("div");
infoPanel.id = "info-popover";
infoPanel.className = "hud-popover hud-el hud-solid";
infoPanel.hidden = true;
const TOUCH_HELP = [["one finger", "rotate and tilt"], ["two fingers", "move"],
    ["pinch", "zoom"], ["double-tap", "zoom in"]];
infoPanel.innerHTML = `<section><h3 class="hud-title">Controls</h3><div class="info-grid">${(matchMedia("(pointer: coarse)").matches ? TOUCH_HELP : [
    ["space", "play / pause"], ["\u2190 \u2192", "back / forward 5s"],
    ["j l", "back / forward 10s"], ["< >", "slower / faster"],
    ["1-8", "camera view"], ["drag", "rotate"], ["right-drag", "pan"],
    ["wheel", "zoom"], ["double-click", "fly in and out"],
]).map(([k, v]) => `<kbd>${k.replace("<", "&lt;").replace(">", "&gt;")}</kbd><span>${v}</span>`).join("")}</div></section>
<section><h3 class="hud-title">Events</h3><div class="info-grid" id="info-events"></div></section>
<section><h3 class="hud-title">Shot pressure</h3><p class="info-text">The wave on the timeline shows when each team was shooting: away above the bar, home below. Every shot attempt (goal, save, miss or block) adds a bell curve about one minute wide, so a run of quick shots builds a peak.</p>
<p class="info-text">Height is shots per 60 minutes: the number of shots a team would take if it kept that pace for a full game. League average is about 55. Darker bands mark times when one side had more skaters.</p></section>`;
// filters.js fills this with the event types of the loaded game.
export const eventKeySection = infoPanel.querySelector("#info-events");
const infoToggle = sheetIcons.querySelector("#info-toggle");
infoToggle.setAttribute("aria-expanded", "false");
function setInfoOpen(open) {
    if (open) { setFiltersOpen(false); setCameraOpen(false); }
    infoPanel.hidden = !open;
    infoToggle.setAttribute("aria-expanded", String(open));
}
infoToggle.addEventListener("click", () => setInfoOpen(infoPanel.hidden));

document.addEventListener("pointerdown", (e) => {
    if (!filterPanel.hidden && !filterPanel.contains(e.target)
        && !filterToggle.contains(e.target)) setFiltersOpen(false);
    if (!cameraPanel.hidden && !cameraPanel.contains(e.target)
        && !cameraToggle.contains(e.target)) setCameraOpen(false);
    if (!infoPanel.hidden && !infoPanel.contains(e.target)
        && !infoToggle.contains(e.target)) setInfoOpen(false);
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        setFiltersOpen(false); setCameraOpen(false); setInfoOpen(false); return;
    }
    const t = e.target;
    if (t.isContentEditable || t.tagName === "INPUT" || e.metaKey || e.ctrlKey) return;
    const i = Number(e.key) - 1;
    if (CAMERA_PRESETS[i]) { setCameraPreset(i); e.preventDefault(); }
});

// Phone stacks legend, shifts and timeline at the bottom; desktop pulls
// legend and shifts out to the sides with position: fixed.
const bottom = document.createElement("div");
bottom.id = "hud-bottom";
export const legendSection = document.createElement("div");
legendSection.id = "legend";
legendSection.className = "hud-el";
export const shiftsSection = document.createElement("div");
shiftsSection.id = "shifts";
shiftsSection.className = "hud-el";
bottom.append(legendSection, shiftsSection);
// timeline.js appends its bar last
export const bottomSlot = bottom;
// Desktop shifts panel is fixed, so it tracks the timeline's live height
// instead of a constant that breaks whenever the bar changes size.
new ResizeObserver(() => {
    hudContainer.style.setProperty("--hud-bottom-h", `${bottom.offsetHeight}px`);
    fitLegend();
}).observe(bottom);

const peek = document.createElement("div");
peek.id = "ev-peek";

hudContainer.append(scoreboard, icons, sheetIcons, filterPanel, cameraPanel,
    infoPanel, peek, bottom);
document.body.appendChild(hudContainer);

// Phone only: one bottom sheet at a time, remembered across games.
const sheetButtons = { events: sheetIcons.querySelector("#events-sheet"),
    shifts: sheetIcons.querySelector("#shifts-sheet") };
const narrow = matchMedia(PHONE_QUERY);
// Phone sheets are exclusive; desktop panels toggle independently.
function setSheet(which) {
    for (const [k, b] of Object.entries(sheetButtons)) {
        hudContainer.classList.toggle(`sheet-${k}`, k === which);
        if (narrow.matches) b.setAttribute("aria-pressed", String(k === which));
    }
    localStorage.setItem("hokej.sheet", which || "");
    fitLegend();
}
function setDesk(k, shown) {
    hudContainer.classList.toggle(`hide-${k}`, !shown);
    localStorage.setItem(`hokej.desk.${k}`, shown ? "1" : "0");
    if (!narrow.matches) sheetButtons[k].setAttribute("aria-pressed", String(shown));
}
function syncButtons() {
    for (const [k, b] of Object.entries(sheetButtons)) b.setAttribute("aria-pressed",
        String(narrow.matches ? hudContainer.classList.contains(`sheet-${k}`)
            : !hudContainer.classList.contains(`hide-${k}`)));
}
// A sheet gets the height between the lowest top control and the timeline.
function measureSheetSpace() {
    const timeline = bottom.querySelector("#timeline");
    if (!narrow.matches || !timeline) return;
    const top = Math.max(...[icons, sheetIcons]
        .map((e) => e.getBoundingClientRect().bottom));
    const flexGap = parseFloat(getComputedStyle(bottom).rowGap) || 0;
    // Clearance below the top controls, matching the timeline's row gap.
    const space = timeline.getBoundingClientRect().top - 2 * flexGap - top;
    hudContainer.style.setProperty("--sheet-max", `${Math.max(0, Math.floor(space))}px`);
}
// The list cannot scroll (phone sheets pass touches to the rink, the desktop
// panel ignores the pointer): show only the newest rows that fit.
function fitLegend() {
    measureSheetSpace();
    const rows = legendSection.querySelectorAll(".row");
    rows.forEach((r) => r.classList.remove("unfit"));
    if (narrow.matches && !hudContainer.classList.contains("sheet-events")) return;
    const limit = legendSection.getBoundingClientRect().top + legendSection.clientHeight;
    let over = false;
    for (const r of rows) {
        over ||= r.getBoundingClientRect().bottom > limit;
        if (over) r.classList.add("unfit");
    }
}
new MutationObserver(fitLegend).observe(legendSection, { childList: true });
addEventListener("resize", fitLegend);
// A stored sheet name may belong to a sheet that no longer exists.
const savedSheet = localStorage.getItem("hokej.sheet");
setSheet(Object.hasOwn(sheetButtons, savedSheet) ? savedSheet : null);
for (const k of Object.keys(sheetButtons))
    setDesk(k, localStorage.getItem(`hokej.desk.${k}`) !== "0");
syncButtons();
narrow.addEventListener("change", () => { syncButtons(); fitLegend(); });
for (const [k, b] of Object.entries(sheetButtons)) {
    b.addEventListener("click", () => {
        if (!narrow.matches) return setDesk(k, hudContainer.classList.contains(`hide-${k}`));
        setSheet(hudContainer.classList.contains(`sheet-${k}`) ? null : k);
    });
}
// A tap on the rink closes the sheet; drags still move the camera.
let tap0 = null;
document.addEventListener("pointerdown", (e) => {
    tap0 = e.target.tagName === "CANVAS" ? [e.clientX, e.clientY] : null; });
document.addEventListener("pointerup", (e) => {
    if (tap0 && Math.hypot(e.clientX - tap0[0], e.clientY - tap0[1]) < 10)
        setSheet(null);
    tap0 = null;
});

let peekTimer = 0;
export function showPeek(row) {
    if (hudContainer.classList.contains("sheet-events")) return;
    peek.replaceChildren(row);
    peek.classList.add("show");
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => peek.classList.remove("show"), 2000);
}
// Keeps a visible peek in step with the list when a seek changes the
// newest event; it does not restart the hide timer.
export function refreshPeek(row) {
    if (!peek.classList.contains("show")) return;
    if (row) peek.replaceChildren(row);
    else peek.classList.remove("show");
}

// teams: [away, home] as { abbrev, color }; info is a dim subtitle line.
export function setScoreboard(teams, info) {
    teams.forEach((t, i) => {
        const side = i === 0 ? 0 : 1;
        if (t.logo) logoEls[side].src = t.logo;
        logoEls[side].alt = t.abbrev;
        abbrevEls[side].textContent = t.abbrev;
        abbrevEls[side].style.borderBottomColor = t.color;
    });
    gameInfo.textContent = info;
}

// s: { period, clock, awayScore, homeScore, awaySog, homeSog, lastGoal, pp }
export function setGameState(s) {
    periodEl.textContent = s.period;
    clockEl.textContent = s.clock;
    scoreEls[0].textContent = s.awayScore;
    scoreEls[1].textContent = s.homeScore;
    sogAway.textContent = s.awaySog;
    sogHome.textContent = s.homeSog;
    ppEls.forEach((el, i) => { el.textContent = s.ppSide === i ? s.pp : ""; });
    scoreboard.title = s.lastGoal;
}
