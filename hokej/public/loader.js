// Loading view shared by the game list and the visualizer. The puck tells the
// stage: it circles while the reply is awaited, paints the ring as data
// arrives, and drops on the dot when the game is drawn. Only faults use words.
import { RELAY_BASE } from "./relay.js";

const SLOW_MS = 2000;
// The relay gives the NHL 5 s and can queue one request behind another.
const GIVE_UP_MS = 20000;
const PROBE_MS = 3000;
const HEADERS = { "X-Histos-App": "hokej" };

const style = document.createElement("style");
style.textContent = `
  .loader { --ld-fg: #111; --ld-dim: #6b7280; --ld-line: #d1d5db;
    display: flex; flex-direction: column; align-items: center; gap: 14px;
    box-sizing: border-box; width: min(320px, 100%); margin: 0 auto;
    padding: 24px 0; color: var(--ld-fg);
    font: 15px/1.35 'Atkinson Hyperlegible Next', sans-serif; }
  .loader.on-dark { --ld-fg: #fff; --ld-dim: rgba(255, 255, 255, 0.68);
    --ld-line: rgba(255, 255, 255, 0.35); }
  /* A stored game loads in about 150 ms; showing the view for less would
     look like a flicker. */
  .loader { animation: ld-in 0.15s 0.15s backwards; }
  @keyframes ld-in { from { opacity: 0; } }
  .loader .rink { position: relative; width: 200px; height: 200px; }
  .loader .rink > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .loader .rink img { position: absolute; top: 67px; width: 66px; height: 66px;
    object-fit: contain; }
  .loader .rink img.away { left: 20px; }
  .loader .rink img.home { right: 20px; }
  .loader .track, .loader .track svg { position: absolute; inset: 0;
    width: 100%; height: 100%; }
  .loader .ring { stroke: #b4c0ca; }
  .loader .marks { stroke: #b4c0ca; }
  .loader .marks .dot { fill: #b4c0ca; stroke: none; }
  .loader .fill { stroke-dasharray: 1 1; stroke-dashoffset: 1;
    transition: stroke-dashoffset 0.25s linear; }
  /* HTML elements, because only those keep turning on the compositor while
     the game is built on the main thread. */
  .loader .orbit { position: absolute; inset: 16px; }
  .loader .tail { position: absolute; inset: -6px; border-radius: 50%;
    background: conic-gradient(transparent 62%, #5b6672);
    -webkit-mask: radial-gradient(closest-side, transparent 93%, #000 94%);
    mask: radial-gradient(closest-side, transparent 93%, #000 94%); }
  .loader .puck { position: absolute; left: 50%; top: -9px;
    width: 22px; height: 22px; margin-left: -11px; border-radius: 50%;
    box-sizing: border-box; background: #16181c; border: 2px solid #3f444d;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.45); }
  .loader.waiting .orbit { animation: ld-orbit 1s linear infinite; }
  .loader:not(.waiting) .tail, .loader.failed .tail { display: none; }
  .loader.receiving .orbit { transition: transform 0.25s linear; }
  /* shows that a stalled download is still alive */
  .loader.receiving .puck { animation: ld-beat 0.8s ease-in-out infinite alternate; }
  .loader.drawing .fill { transition: none; }
  .loader.drawing .marks { stroke: #d3202f; }
  .loader.drawing .marks .dot { fill: #d3202f; }
  .loader.drawing .puck { translate: 0 82px; animation: ld-drop 0.15s ease-in; }
  .loader.failed .ring { stroke-dasharray: 9 9; }
  .loader.failed .orbit, .loader.failed .puck { animation-play-state: paused; }
  @keyframes ld-orbit { to { transform: rotate(1turn); } }
  @keyframes ld-beat { to { scale: 1.3; } }
  @keyframes ld-drop { from { translate: 0 0; } }
  .loader .note { min-height: 2.7em; text-align: center; }
  .loader .actions { display: flex; gap: 10px; }
  /* Keeps its space, so the view does not move when the buttons appear. */
  .loader .actions { min-height: 40px; }
  .loader .actions[hidden] { visibility: hidden; }
  .loader .actions button { min-height: 40px; padding: 6px 16px; font: inherit;
    font-weight: 600; cursor: pointer; border-radius: 6px; color: var(--ld-fg);
    background: none; border: 1px solid var(--ld-line); }
  @media (prefers-reduced-motion: reduce) {
    .loader, .loader .orbit, .loader .puck { animation: none !important; }
    .loader .orbit, .loader .fill { transition: none !important; } }
`;
document.head.appendChild(style);

// An end-zone faceoff circle, with the two clubs lined up at the dot.
const RINK = `<svg viewBox="-100 -100 200 200" fill="none" stroke-width="3">
  <circle r="99" fill="#eef5fa"/>
  <circle class="ring" r="84" stroke-width="4"/>
  <g class="marks"><path d="M-7-85v-11M7-85v-11M-7 85v11M7 85v11"/>
  <circle class="dot" r="8"/>
  <path d="M-10-28v12h-10M10-28v12h10M-10 28v-12h-10M10 28v-12h10"/></g></svg>
  <div class="track"><svg viewBox="-100 -100 200 200" fill="none">
  <path class="fill" pathLength="1" stroke="#d3202f" stroke-width="6"
    d="M0-84a84 84 0 0 1 0 168a84 84 0 0 1 0-168"/></svg>
  <div class="orbit"><div class="tail"></div><div class="puck"></div></div></div>`;

export class LoadError extends Error {}

const HTTP_REASON = {
    400: "This game number is not valid.",
    404: "The hokej server has no such page.",
    429: "Too many requests from your connection. Wait a minute, then try again.",
    502: "The hokej server works, but the NHL did not send the data.",
    503: "The hokej server is busy. Try again in a few seconds.",
};

// What a slow first reply means depends on whether the relay answers a
// request that needs nothing from the NHL. An invalid id is one: always 400.
async function relayAnswers() {
    try {
        const r = await fetch(RELAY_BASE + "/v1/game/0", { headers: HEADERS,
            cache: "no-store", signal: AbortSignal.timeout(PROBE_MS) });
        return r.status === 400;
    } catch {
        return false;
    }
}

function frame() {
    // hidden tabs get no animation frames
    return new Promise((done) => {
        requestAnimationFrame(() => done());
        setTimeout(done, 100);
    });
}

const STAGES = ["waiting", "receiving", "drawing"];

// teams: [{ abbrev, logo }] away then home, or null when not known yet.
// size: usual body size in bytes. The real one is not known in advance, because
// the length header counts compressed bytes.
export function createLoader({ title, teams, dark, size, onRetry, onBack }) {
    const root = document.createElement("div");
    root.className = "loader" + (dark ? " on-dark" : "");
    root.innerHTML = `<div class="rink" role="img">${RINK}</div>
      <div class="note" role="status"></div>
      <div class="actions" hidden></div>`;
    const track = root.querySelector(".track");
    const orbit = root.querySelector(".orbit");
    const fill = root.querySelector(".fill");
    const note = root.querySelector(".note");
    const actions = root.querySelector(".actions");
    root.querySelector(".rink").setAttribute("aria-label", title);
    teams?.forEach((t, i) => {
        if (!t.logo) return;
        const img = document.createElement("img");
        img.className = i ? "home" : "away";
        img.alt = "";
        img.src = t.logo;
        root.querySelector(".rink").append(img);
    });
    let step = -1;
    let bytes = 0;
    let cause = "";
    let timer = 0;
    let stopped = false;

    function button(text, onClick) {
        const b = document.createElement("button");
        b.textContent = text;
        b.addEventListener("click", onClick);
        return b;
    }

    function showProgress(part) {
        orbit.style.transform = `rotate(${part}turn)`;
        fill.style.strokeDashoffset = 1 - part;
    }

    async function explainSlow() {
        const slowStep = step;
        if (onBack) {
            actions.replaceChildren(button("Back to games", onBack));
            actions.hidden = false;
        }
        if (!navigator.onLine) {
            note.textContent = "Your device is offline.";
        } else if (step === 0) {
            const up = await relayAnswers();
            if (step !== slowStep || stopped) return;
            cause = up
                ? "The hokej server works, but the NHL did not reply."
                : "The hokej server does not answer. It is down, or your "
                    + "connection has a problem.";
            if (!up) note.textContent = cause;
        }
    }

    function stop() {
        stopped = true;
        clearTimeout(timer);
    }

    function next() {
        if (step === 0) {
            // the ring fills from the point the puck has reached
            const turn = orbit.getAnimations()[0]?.effect
                .getComputedTiming().progress ?? 0;
            track.style.rotate = `${turn}turn`;
        }
        if (step >= 0) root.classList.remove(STAGES[step]);
        step += 1;
        root.classList.add(STAGES[step]);
        if (step === 2) showProgress(1);
        note.textContent = "";
        actions.hidden = true;
        clearTimeout(timer);
        // the request of a replaced loader still runs to its end
        if (!stopped) timer = setTimeout(explainSlow, SLOW_MS);
    }

    return {
        root,
        stop,

        async fetchJSON(path) {
            next();
            const signal = AbortSignal.timeout(GIVE_UP_MS);
            try {
                const r = await fetch(RELAY_BASE + path, { headers: HEADERS, signal });
                if (!r.ok) {
                    throw new LoadError(HTTP_REASON[r.status]
                        ?? `The hokej server failed (HTTP ${r.status}).`);
                }
                next();
                const chunks = [];
                const reader = r.body.getReader();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    bytes += value.length;
                    showProgress(Math.min(bytes / size, 0.95));
                }
                return JSON.parse(await new Blob(chunks).text());
            } catch (e) {
                if (e instanceof LoadError) throw e;
                if (e instanceof SyntaxError) {
                    throw new LoadError("The hokej server sent damaged data.");
                }
                if (!navigator.onLine) throw new LoadError("Your device is offline.");
                if (signal.aborted) {
                    throw new LoadError(step === 0
                        ? `No reply after ${GIVE_UP_MS / 1000} seconds. ${cause}`
                        : `The download did not finish in ${GIVE_UP_MS / 1000} seconds.`);
                }
                throw new LoadError(step === 0
                    ? "The hokej server cannot be reached. It is down, or your "
                        + "connection has a problem."
                    : "The connection broke during the download.");
            }
        },

        // Paints the step before the synchronous work and waits for its result
        // to reach the screen.
        async draw(work) {
            next();
            await frame();
            work();
            await frame();
            await frame();
        },

        fail(reason) {
            stop();
            root.classList.add("failed");
            note.textContent = reason;
            actions.replaceChildren(button("Try again", onRetry));
            if (onBack) actions.append(button("Back to games", onBack));
            actions.hidden = false;
        },
    };
}
