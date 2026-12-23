import { expect, test } from "bun:test";
import { tideScale, tideSeries } from "./public/tide.js";

const HEIGHT = 52;

// A one-period game with `count` home shots, one every `gap` seconds.
function game(count, gap) {
    return {
        away: { id: 1 }, home: { id: 2 },
        periods: [{ number: 1, start: 0, length: 1200 }],
        plays: Array.from({ length: count }, (_, i) => ({
            gameSeconds: 600 + i * gap, type: "shot-on-goal", teamId: 2,
        })),
    };
}

const peakOf = (series) => Math.max(...series.flatMap((p) =>
    [...p.away, ...p.home]));

test("ordinary games share one scale, so heights compare", () => {
    const quiet = tideSeries(game(1, 0));
    const busy = tideSeries(game(8, 10));
    expect(peakOf(busy)).toBeGreaterThan(150);
    expect(peakOf(busy)).toBeLessThan(280);
    expect(tideScale(busy, HEIGHT)).toBe(tideScale(quiet, HEIGHT));
});

test("an extreme peak on either side fits the full height exactly", () => {
    const home = tideSeries(game(20, 2));
    expect(peakOf(home)).toBeGreaterThan(280);
    expect(peakOf(home) * tideScale(home, HEIGHT)).toBeCloseTo(HEIGHT, 6);
    const away = home.map((p) => ({ ...p, away: p.home, home: p.away }));
    expect(tideScale(away, HEIGHT)).toBe(tideScale(home, HEIGHT));
});

test("a game with no shots has a finite scale", () => {
    expect(tideScale([], HEIGHT)).toBeGreaterThan(0);
    expect(tideScale(tideSeries(game(0, 0)), HEIGHT)).toBeLessThan(1);
});
