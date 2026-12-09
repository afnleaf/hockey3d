// Renderer, camera, controls and the render loop. THREE is the
// global set by three_global.js.
import { RinkControls } from "./rinkControls.js";

const w = window.innerWidth;
const h = window.innerHeight;
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.autoClear = false;
// Capped at 2: 3x displays would add 2.25x fill cost for little visible gain.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(w, h);
renderer.physicallyCorrectLights = true;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.zIndex = "1";

// Near plane sets depth precision; at 0.1 the 0.05ft gaps between ice layers z-fight.
export const camera = new THREE.PerspectiveCamera(75, w / h, 1, 4000);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x878787);

export const controls = new RinkControls(camera, renderer.domElement);

// 35° elevation gives the broadcast look; nets sit at x=±89, benches at +y.
const TILT = 35 * Math.PI / 180;
// Matches the controls' TILT_MAX so a preset is not clamped after the tween.
const BIRD_TILT = 85 * Math.PI / 180;
// Boards outline plus cap height; the fit keeps all of it on screen.
const FIT_POINTS = [];
for (const x of [-100, 0, 100]) for (const y of [-42.5, 42.5]) for (const z of [0, 3.5])
    FIT_POINTS.push(new THREE.Vector3(x, y, z));
// The HUD is see-through, so the rink fits the whole viewport less this
// margin (CSS px), not the space between HUD elements.
const VIEW_MARGIN = 8;
export const CAMERA_PRESETS = [
    { name: "Penalty box side", az: -Math.PI / 2, tilt: TILT },
    { name: "Bench side", az: Math.PI / 2, tilt: TILT },
    { name: "Left net bottom", az: Math.PI, tilt: TILT },
    { name: "Right net bottom", az: 0, tilt: TILT },
    { name: "Penalty box side, top", az: -Math.PI / 2, tilt: BIRD_TILT },
    { name: "Bench side, top", az: Math.PI / 2, tilt: BIRD_TILT },
    { name: "Left net bottom, top", az: Math.PI, tilt: BIRD_TILT },
    { name: "Right net bottom, top", az: 0, tilt: BIRD_TILT },
];

function presetPos(az, tilt, d) {
    return [d * Math.cos(tilt) * Math.cos(az), d * Math.cos(tilt) * Math.sin(az), d * Math.sin(tilt)];
}

const fitCam = new THREE.PerspectiveCamera();
const fitV = new THREE.Vector3();
// Smallest distance at which the rink fits inside the HUD-free area.
function fitDistance(az, tilt, aspect, insets) {
    fitCam.fov = camera.fov;
    fitCam.aspect = aspect;
    fitCam.near = camera.near;
    fitCam.far = camera.far;
    fitCam.up.set(0, 0, 1);
    fitCam.updateProjectionMatrix();
    const fits = (d) => {
        fitCam.position.set(...presetPos(az, tilt, d));
        fitCam.lookAt(0, 0, 0);
        fitCam.updateMatrixWorld();
        return FIT_POINTS.every((p) => {
            fitV.copy(p).project(fitCam);
            return fitV.z < 1 && fitV.x >= -1 + insets.side && fitV.x <= 1 - insets.side
                && fitV.y >= -1 + insets.bottom && fitV.y <= 1 - insets.top;
        });
    };
    let lo = 8, hi = 800;
    for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) hi = mid; else lo = mid;
    }
    return hi;
}

function screenInsets() {
    const w = window.innerWidth, h = window.innerHeight;
    return { top: 2 * VIEW_MARGIN / h, bottom: 2 * VIEW_MARGIN / h,
        side: 2 * VIEW_MARGIN / w };
}

export function presetPose(i, aspect = camera.aspect, insets = screenInsets()) {
    const p = CAMERA_PRESETS[i];
    const dist = fitDistance(p.az, p.tilt, aspect, insets);
    return { az: p.az, tilt: p.tilt, dist, pos: presetPos(p.az, p.tilt, dist) };
}

const TWEEN_MS = 600;

// Presets orbit centre ice, so the tween runs in the controls' spherical state.
export function setCameraPreset(i, animate = true) {
    const p = CAMERA_PRESETS[i];
    if (!p) return;
    const { az, tilt, dist } = presetPose(i);
    controls.flyTo({ x: 0, y: 0, dist, az, tilt }, animate ? TWEEN_MS : 0);
    fittedPreset = i;
}

const THUMB_W = 160;
const THUMB_H = 90;

// Rendered once per call; toDataURL must run in the same task as render
// because the drawing buffer is not preserved.
export function presetSnapshots() {
    const cam = new THREE.PerspectiveCamera(camera.fov, THUMB_W / THUMB_H, camera.near, camera.far);
    const src = renderer.domElement;
    const out = document.createElement("canvas");
    out.width = THUMB_W;
    out.height = THUMB_H;
    const ctx = out.getContext("2d");
    const urls = CAMERA_PRESETS.map((p, i) => {
        cam.position.set(...presetPose(i, src.width / src.height).pos);
        cam.up.set(0, 0, 1);
        cam.lookAt(0, 0, 0);
        cam.aspect = src.width / src.height;
        cam.updateProjectionMatrix();
        renderer.clear();
        renderer.render(scene, cam);
        const sw = Math.min(src.width, src.height * THUMB_W / THUMB_H);
        const sh = sw * THUMB_H / THUMB_W;
        ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, THUMB_W, THUMB_H);
        return out.toDataURL("image/jpeg", 0.8);
    });
    renderer.clear();
    renderer.render(scene, camera);
    return urls;
}

// The view follows the screen's orientation: portrait looks down the rink's
// length so the rink fills the tall screen. Rotating resets it, unless the
// user turned on "Remember view", which keeps the exact view across loads.
const LANDSCAPE_PRESET = 0;
const PORTRAIT_PRESET = 2;
const REMEMBER_KEY = "hokej.rememberView";
const VIEW_KEY = "hokej.view";
let rememberView = localStorage.getItem(REMEMBER_KEY) === "1";
let autoPortrait = null;
// The preset the camera still shows, so a resize can refit it; null once the
// user drags, pinches, wheels or double-clicks.
let fittedPreset = null;
const dropFit = () => { fittedPreset = null; };
renderer.domElement.addEventListener("wheel", dropFit);
renderer.domElement.addEventListener("dblclick", dropFit);
renderer.domElement.addEventListener("pointermove", (e) => { if (e.buttons) dropFit(); });
function orientationView() {
    autoPortrait = window.innerHeight > window.innerWidth;
    setCameraPreset(autoPortrait ? PORTRAIT_PRESET : LANDSCAPE_PRESET, false);
}
function autoCamera() {
    if (rememberView) return;
    if ((window.innerHeight > window.innerWidth) !== autoPortrait) orientationView();
    else if (fittedPreset !== null) setCameraPreset(fittedPreset, false);
}

function saveView() {
    if (!rememberView) return;
    const c = controls;
    localStorage.setItem(VIEW_KEY, JSON.stringify({ x: c.target.x, y: c.target.y,
        dist: c.dist, az: c.az, tilt: c.tilt }));
}

function loadView() {
    try {
        const v = JSON.parse(localStorage.getItem(VIEW_KEY));
        const keys = ["x", "y", "dist", "az", "tilt"];
        return v && keys.every((k) => Number.isFinite(v[k])) ? v : null;
    } catch {
        return null;
    }
}

export const isRememberView = () => rememberView;
export function setRememberView(on) {
    rememberView = on;
    localStorage.setItem(REMEMBER_KEY, on ? "1" : "0");
    if (on) {
        saveView();
    } else {
        localStorage.removeItem(VIEW_KEY);
        autoPortrait = window.innerHeight > window.innerWidth;
    }
}

// Saving on hide catches every drag and pinch without a write per frame;
// mobile browsers fire visibilitychange where unload never fires.
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveView();
});
window.addEventListener("pagehide", saveView);

const savedView = rememberView ? loadView() : null;
if (savedView) controls.flyTo(savedView, 0);
else orientationView();

const debugHelpers = new THREE.Group();
function renderTools() {
    const gridHelper = new THREE.GridHelper(1000, 40);
    gridHelper.rotation.x = Math.PI / 2;
    debugHelpers.add(gridHelper, new THREE.AxesHelper(500));
    debugHelpers.visible = false;
    scene.add(debugHelpers);
}

// Exposed so headless probes can read renderer.info.
window.__renderer = renderer;

const stats = new THREE.Stats();
const triPanel = stats.addPanel(new THREE.Stats.Panel("ktri", "#ff8", "#221"));
const drawPanel = stats.addPanel(new THREE.Stats.Panel("draws", "#f8f", "#212"));
Object.assign(stats.dom.style, {
    zIndex: "3000", left: "auto", right: "0", top: "0",
    display: "flex", opacity: "0.8",
});
// One row of reduced canvases fits beside the scoreboard on a phone.
for (const c of stats.dom.children) Object.assign(c.style, { width: "60px", height: "36px" });
document.body.appendChild(stats.dom);

let statsWanted = false;
let statsInGame = false;
export function setStatsVisible(shown) {
    statsWanted = shown;
    const on = statsWanted && statsInGame;
    stats.dom.style.display = on ? "flex" : "none";
    debugHelpers.visible = on;
}
export function setStatsInGame(inGame) {
    statsInGame = inGame;
    setStatsVisible(statsWanted);
}

const frameHooks = [];

// fn(nowMs) runs once per animation frame before rendering.
export function onFrame(fn) {
    frameHooks.push(fn);
}

function animate(now) {
    requestAnimationFrame(animate);
    for (const fn of frameHooks) fn(now);
    controls.update(now);
    renderer.render(scene, camera);
    triPanel.update(renderer.info.render.triangles / 1000, 500);
    drawPanel.update(renderer.info.render.calls, 2000);
    stats.update();
}

window.addEventListener("resize", () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    autoCamera();
});

renderTools();
requestAnimationFrame(animate);
