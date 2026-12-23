import { beforeEach, expect, test } from "bun:test";
import * as THREE from "three";
import { RinkControls } from "./public/rinkControls.js";

globalThis.THREE = THREE;
const W = 390;
const H = 844;
const DEG = Math.PI / 180;
let c, fire;

beforeEach(() => {
    const on = {};
    const dom = {
        style: {}, clientWidth: W, clientHeight: H,
        addEventListener: (type, f) => { on[type] = f; },
        setPointerCapture() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    };
    c = new RinkControls(new THREE.PerspectiveCamera(75, W / H, 1, 4000), dom);
    c.tilt = 50 * DEG;
    c.update();
    fire = (type, id, x, y, extra) => on[type]({ type, pointerId: id, clientX: x, clientY: y,
        pointerType: "touch", button: 0, ctrlKey: false, ...extra });
});

const view = () => ({ x: c.target.x, y: c.target.y, dist: c.dist, az: c.az, tilt: c.tilt });
const ice = (x, y) => { expect(c._ground(x, y)).toBe(true); return c._hit.clone(); };

// Moves fingers [id, x0, y0, x1, y1] together, one frame per step.
function drag(fingers, steps = 10) {
    for (let i = 1; i <= steps; i++) {
        for (const [id, x0, y0, x1, y1] of fingers) {
            fire("pointermove", id, x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps);
        }
        c.update();
    }
}

test("one finger turns and tilts without moving the rink", () => {
    const v = view();
    fire("pointerdown", 1, 40, 400);
    drag([[1, 40, 400, 340, 460]]);
    expect(v.az - c.az).toBeGreaterThan(110 * DEG);
    expect(c.tilt).toBeGreaterThan(v.tilt);
    expect([c.target.x, c.target.y, c.dist]).toEqual([v.x, v.y, v.dist]);
});

test("a fast two-finger drag keeps the ice under the fingers and does not zoom", () => {
    const v = view();
    fire("pointerdown", 1, 100, 500);
    fire("pointerdown", 2, 200, 500);
    drag([[1, 100, 500, 220, 600], [2, 200, 500, 320, 600]], 2);
    const held = ice(270, 600);
    expect(c.dist).toBe(v.dist);
    expect(c.az).toBe(v.az);
    expect(c.tilt).toBe(v.tilt);
    expect(Math.hypot(c.target.x - v.x, c.target.y - v.y)).toBeGreaterThan(10);
    drag([[1, 220, 600, 150, 450], [2, 320, 600, 250, 450]]);
    expect(ice(200, 450).distanceTo(held)).toBeLessThan(0.01);
});

test("a pinch zooms about the point between the fingers and never turns", () => {
    const v = view();
    fire("pointerdown", 1, 150, 500);
    fire("pointerdown", 2, 250, 500);
    const held = ice(200, 500);
    drag([[1, 150, 500, 80, 460], [2, 250, 500, 320, 540]]);
    expect(c.dist).toBeLessThan(v.dist * 0.8);
    expect(c.az).toBe(v.az);
    expect(ice(200, 500).distanceTo(held)).toBeLessThan(0.01);
});

test("a pinch can start during a drag", () => {
    const v = view();
    fire("pointerdown", 1, 100, 500);
    fire("pointerdown", 2, 200, 500);
    drag([[1, 100, 500, 100, 560], [2, 200, 500, 200, 560]]);
    expect(c.dist).toBe(v.dist);
    drag([[1, 100, 560, 60, 560], [2, 200, 560, 300, 560]]);
    expect(c.dist).toBeLessThan(v.dist);
});

test("lifting one finger holds the view until the other clearly drags", () => {
    fire("pointerdown", 1, 100, 500);
    fire("pointerdown", 2, 200, 500);
    drag([[1, 100, 500, 140, 540], [2, 200, 500, 240, 540]]);
    fire("pointerup", 2, 240, 540);
    const v = view();
    drag([[1, 140, 540, 160, 550]]);
    expect(view()).toEqual(v);
    drag([[1, 160, 550, 260, 550]]);
    expect(c.az).toBeLessThan(v.az);
    expect([c.target.x, c.target.y]).toEqual([v.x, v.y]);
});

test("replacing a finger does not jump the view", () => {
    fire("pointerdown", 1, 100, 500);
    fire("pointerdown", 2, 200, 500);
    drag([[1, 100, 500, 140, 540], [2, 200, 500, 240, 540]]);
    fire("pointerdown", 3, 300, 200);
    fire("pointerup", 1, 140, 540);
    const v = view();
    fire("pointermove", 3, 301, 200);
    c.update();
    expect(view()).toEqual(v);
});

test("double-tap flies in; two-finger taps do not", () => {
    const tap = (id) => { fire("pointerdown", id, 200, 500); fire("pointerup", id, 200, 500); };
    for (let i = 0; i < 2; i++) {
        fire("pointerdown", 1, 150, 500);
        fire("pointerdown", 2, 250, 500);
        fire("pointerup", 2, 250, 500);
        fire("pointerup", 1, 150, 500);
    }
    expect(c.anim).toBe(null);
    tap(1);
    expect(c.anim).toBe(null);
    tap(1);
    expect(c.to.dist).toBeCloseTo(c.dist * 0.4);
});

test("two fingers on the sky still move the rink the way they drag", () => {
    c.tilt = 10 * DEG;
    c.update();
    const v = view();
    expect(c._ground(200, 100)).toBe(false);
    fire("pointerdown", 1, 150, 100);
    fire("pointerdown", 2, 250, 100);
    drag([[1, 150, 100, 200, 100], [2, 250, 100, 300, 100]]);
    // The camera looks along +y, so a drag to the right moves the target to -x.
    expect(c.target.x).toBeLessThan(v.x - 5);
    expect(c.target.y).toBeCloseTo(v.y);
    drag([[1, 200, 100, 200, 200], [2, 300, 100, 300, 200]]);
    expect(c.target.y).toBeGreaterThan(v.y + 5);
});

test("mouse: left drag rotates at the height's scale, right drag pans", () => {
    const mouse = { pointerType: "mouse" };
    const v = view();
    fire("pointerdown", 1, 100, 500, mouse);
    fire("pointermove", 1, 200, 500, mouse);
    fire("pointerup", 1, 200, 500, mouse);
    expect(v.az - c.az).toBeCloseTo(100 / H * Math.PI);
    const w = view();
    fire("pointerdown", 1, 100, 500, { ...mouse, button: 2 });
    fire("pointermove", 1, 110, 500, mouse);
    fire("pointermove", 1, 200, 500, mouse);
    expect(c.az).toBe(w.az);
    expect(Math.hypot(c.target.x - w.x, c.target.y - w.y)).toBeGreaterThan(5);
});
