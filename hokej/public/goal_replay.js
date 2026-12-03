// Standalone player for one NHL goal replay (window.GOAL_REPLAY, 10 Hz
// tracking frames) on the shared rink.
import { scene, onFrame, setStatsVisible, setCameraPreset } from "./scene.js";
import { renderRink, setBenchColors } from "./rink.js";
import { gameColors } from "./events.js";

// Replay units are inches from a rink corner; its y axis runs opposite to
// the play-by-play y the scene uses (shot frame 99 sits at y +18.7 ft,
// play-by-play yCoord is -20).
const INCHES_PER_FOOT = 12;
const HALF_LENGTH = 100;
const HALF_WIDTH = 42.5;
const toRinkX = (x) => x / INCHES_PER_FOOT - HALF_LENGTH;
const toRinkY = (y) => HALF_WIDTH - y / INCHES_PER_FOOT;

const FRAME_RATE = 10;
const PUCK_ID = "1";
const AWAY_ID = 21;
const HOME_ID = 10;
const PLAYER_RADIUS = 1.2;
const PLAYER_HEIGHT = 5;
// True size (3 in) is invisible from the broadcast camera.
const PUCK_RADIUS = 0.5;

const frames = window.GOAL_REPLAY;
const lastFrame = frames.length - 1;

renderRink();
setStatsVisible(false);
setCameraPreset(0, false);

const colors = gameColors(AWAY_ID, HOME_ID);
const hex = (c) => "#" + c.toString(16).padStart(6, "0");
setBenchColors(hex(colors.get(HOME_ID)), hex(colors.get(AWAY_ID)));

function numberSprite(text, color) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(64, 64, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 64px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 64, 68);
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture, depthTest: false }));
    sprite.scale.set(4, 4, 1);
    sprite.position.z = PLAYER_HEIGHT + 2.5;
    sprite.renderOrder = 2;
    return sprite;
}

function playerMarker(entity) {
    const color = colors.get(entity.teamId);
    const group = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(PLAYER_RADIUS, PLAYER_RADIUS, PLAYER_HEIGHT, 20),
        new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    body.rotation.x = Math.PI / 2;
    body.position.z = PLAYER_HEIGHT / 2;
    group.add(body, numberSprite(String(entity.sweaterNumber), hex(color)));
    return group;
}

function puckMarker() {
    const group = new THREE.Group();
    const puck = new THREE.Mesh(
        new THREE.CylinderGeometry(PUCK_RADIUS, PUCK_RADIUS, 0.3, 24),
        new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 }));
    puck.rotation.x = Math.PI / 2;
    puck.position.z = 0.15;
    const halo = new THREE.Mesh(
        new THREE.RingGeometry(PUCK_RADIUS * 1.6, PUCK_RADIUS * 2.2, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd200, depthTest: false }));
    halo.position.z = 0.12;
    halo.renderOrder = 2;
    group.add(puck, halo);
    return group;
}

const markers = new Map();
for (const frame of frames) {
    for (const [id, entity] of Object.entries(frame.onIce)) {
        if (markers.has(id)) continue;
        const marker = id === PUCK_ID ? puckMarker() : playerMarker(entity);
        markers.set(id, marker);
        scene.add(marker);
    }
}

function showFrame(position) {
    const i = Math.min(Math.floor(position), lastFrame);
    const a = frames[i].onIce;
    const b = frames[Math.min(i + 1, lastFrame)].onIce;
    const t = position - i;
    for (const [id, marker] of markers) {
        const p = a[id];
        marker.visible = p !== undefined;
        if (!p) continue;
        const q = b[id] ?? p;
        marker.position.set(
            toRinkX(p.x + (q.x - p.x) * t),
            toRinkY(p.y + (q.y - p.y) * t), 0);
    }
}

const toggle = document.getElementById("replay-toggle");
const scrub = document.getElementById("replay-scrub");
const frameLabel = document.getElementById("replay-frame");
scrub.max = String(lastFrame);

let position = 0;
let playing = true;
let lastNow = null;

function setPosition(p) {
    position = p;
    scrub.value = String(p);
    frameLabel.textContent = `${Math.floor(p) + 1} / ${frames.length}`;
    showFrame(p);
}

function setPlaying(on) {
    playing = on;
    toggle.textContent = on ? "Pause" : "Play";
    lastNow = null;
}

toggle.addEventListener("click", () => setPlaying(!playing));
scrub.addEventListener("input", () => {
    setPlaying(false);
    setPosition(Number(scrub.value));
});

onFrame((now) => {
    if (!playing) return;
    if (lastNow !== null) {
        let next = position + (now - lastNow) / 1000 * FRAME_RATE;
        if (next > lastFrame) next = 0;
        setPosition(next);
    }
    lastNow = now;
});

setPosition(0);

// Headless probes seek to a frame without driving the range input.
window.__replay = { seek: (p) => { setPlaying(false); setPosition(p); } };
