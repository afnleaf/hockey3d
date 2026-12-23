// Shot pressure for the timeline, after hockeyviz.com/howto/tide: every
// shot attempt becomes a unit-area bell curve, the curves are summed for a
// period and folded at the period edges (hockeyviz.com/howto/smoothing) so
// pressure does not leak into the next period. Values are shots per 60.
const ATTEMPTS = new Set(["shot-on-goal", "missed-shot", "blocked-shot", "goal"]);

// Seconds, the spread of one shot's bell. McCurdy does not publish his
// scale; 60 matches the peaks of his 2026-12-06 SJS at PIT chart.
const SHAPE = 60;
const STEP = 2;
// Above the highest peak (275) in the 34 games of 2026-12-19 to 12-22.
const FULL_HEIGHT = 280;

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

// Unit-area normal bell, density per second.
function bell(d, s) {
    return INV_SQRT_2PI / s * Math.exp(-0.5 * (d / s) ** 2);
}

// Pixels per unit of pressure for a chart `height` px tall on each side. The
// scale is the same in every game so heights compare between games, except
// that a game with a higher peak shrinks until the peak fits.
export function tideScale(series, height) {
    let peak = FULL_HEIGHT;
    for (const p of series) {
        for (const v of p.away) peak = Math.max(peak, v);
        for (const v of p.home) peak = Math.max(peak, v);
    }
    return height / peak;
}

export function tideSeries(game, shape = SHAPE) {
    const teams = [game.away.id, game.home.id];
    const out = [];
    for (const period of game.periods) {
        if (!period.length) continue;
        const a = period.start, b = period.start + period.length;
        const shots = new Map(teams.map((id) => [id, []]));
        for (const p of game.plays) {
            if (p.gameSeconds < a || p.gameSeconds >= b) continue;
            if (!ATTEMPTS.has(p.type) || !shots.has(p.teamId)) continue;
            shots.get(p.teamId).push(p.gameSeconds);
        }
        const n = Math.floor((b - a) / STEP) + 1;
        const series = new Map();
        for (const id of teams) {
            const times = shots.get(id);
            const values = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const x = a + i * STEP;
                let sum = 0;
                for (const xi of times) {
                    sum += bell(x - xi, shape)
                        + bell(x - (2 * a - xi), shape)
                        + bell(x - (2 * b - xi), shape);
                }
                values[i] = sum * 3600;
            }
            series.set(id, values);
        }
        out.push({ start: a, length: period.length, step: STEP,
            away: series.get(game.away.id), home: series.get(game.home.id) });
    }
    return out;
}

// Shaded spans: any time the skater counts differ, from penalties or a
// pulled goalie. situationCode is goalieA skatersA skatersH goalieH.
export function advantageIntervals(game) {
    const plays = game.plays.filter((p) => p.situationCode?.length === 4
        && p.periodType !== "SO");
    const periodOf = new Map(game.periods.map((p) => [p.number, p]));
    const spans = [];
    plays.forEach((p, i) => {
        const period = periodOf.get(p.period);
        if (!period) return;
        const end = Math.min(period.start + period.length,
            plays[i + 1]?.gameSeconds ?? Infinity);
        const away = +p.situationCode[1], home = +p.situationCode[2];
        if (away === home || end <= p.gameSeconds) return;
        spans.push({ start: p.gameSeconds, end,
            side: away > home ? 0 : 1 });
    });
    const merged = [];
    for (const s of spans) {
        const last = merged.at(-1);
        if (last && last.side === s.side && last.end >= s.start) {
            last.end = Math.max(last.end, s.end);
        } else {
            merged.push({ ...s });
        }
    }
    return merged;
}
