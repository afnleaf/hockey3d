// Opens the packed page in headless Chrome against the relay baked into it:
// the game list must load, and a game opened from it must draw.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

// A past day with finished games, so the result does not depend on today.
const DATE = "2026-12-21";
const TIMEOUT_MS = 30000;

const html = await readFile(process.argv[2]);
const server = createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));

let browser;
const errors = [];
let step = "start Chrome";
try {
    browser = await chromium.launch({ channel: "chrome" });
    const page = await browser.newPage();
    page.setDefaultTimeout(TIMEOUT_MS);
    page.on("pageerror", (e) => errors.push(e.message));

    step = "load the game list";
    await page.goto(`http://127.0.0.1:${server.address().port}/#date=${DATE}`);
    await page.locator("button.game-card").first().click();

    step = "draw a game";
    await page.waitForFunction(() => / @ .* - hokej$/.test(document.title)
        && document.querySelector("#visualizer-status").hidden
        && document.querySelector("#shifts").textContent.trim());
    if (errors.length) throw new Error("page errors");
    console.log(`page check passed: ${await page.title()}`);
} catch (e) {
    console.error(`page check failed at "${step}": ${e.message}`);
    for (const text of errors) console.error(`  page error: ${text}`);
    process.exitCode = 1;
} finally {
    await browser?.close();
    server.close();
}
