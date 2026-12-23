// Google Earth-style camera for a Z-up rink with the ice at z=0. The state
// is a ground target plus distance, azimuth and tilt, so the camera can
// never roll and never pass under the ice.

const DEG = Math.PI / 180;
const TILT_MIN = 10 * DEG;
const TILT_MAX = 85 * DEG;
// At MIN_DIST and TILT_MIN the eye sits about 1.4ft above the ice.
const MIN_DIST = 8;
const MAX_DIST = 800;
// Below FLATTEN_DIST the tilt cap falls linearly to TILT_MIN at MIN_DIST.
const FLATTEN_DIST = 70;
// Room to explore the stands and concourse around the boards at x=±100, y=±42.5.
const BOUND_X = 250;
const BOUND_Y = 150;
// Below this eye height the camera must stay inside the boards and glass.
const LOW_Z = 12;
// Rays that hit the ice beyond this are near the horizon and too unstable to drag.
const MAX_HIT = 1500;
const DRAG_PX = 4;
const TAP_MS = 300;
const TAP_PX = 24;
const TOUCH_SLOP = 10;
// Fingers rarely leave the glass together; the last one down must travel this
// far before it turns the view.
const LIFT_SLOP = 30;
// The finger gap must change this much before a two-finger drag also zooms.
const PINCH_SLOP = 18;
// Ice farther than this many camera distances races past under a small drag.
const FAR_GRAB = 4;
// Wheel zoom closes this share of the remaining gap every 16ms (~150ms settle).
const ZOOM_EASE = 0.25;

export class RinkControls {
    constructor(camera, dom) {
        this.camera = camera;
        this.dom = dom;
        this.target = new THREE.Vector3();
        this.dist = 100;
        this.az = -Math.PI / 2;
        this.tilt = 35 * DEG;
        this._eff = this.tilt;
        this.anim = null;
        this._zoom = null;
        this._t = performance.now();
        this.from = { x: 0, y: 0, dist: 0, az: 0, tilt: 0 };
        this.to = { x: 0, y: 0, dist: 0, az: 0, tilt: 0 };

        this._ray = new THREE.Raycaster();
        this._ndc = new THREE.Vector2();
        this._plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        this._hit = new THREE.Vector3();
        this._grab = new THREE.Vector3();
        this._pointers = new Map();
        this._mode = null;
        this._downX = 0;
        this._downY = 0;
        this._slop = DRAG_PX;
        this._moved = false;
        this._canTap = false;
        this._lastTap = { t: -1e9, x: 0, y: 0 };
        this._two = { mx: 0, my: 0, len: 0, accX: 0, accY: 0, accLen: 0, pan: false, pinch: false };
        this._twoDirty = false;
        this._g = { mx: 0, my: 0, len: 0 };

        dom.style.touchAction = "none";
        dom.addEventListener("pointerdown", (e) => this._onDown(e));
        dom.addEventListener("pointermove", (e) => this._onMove(e));
        dom.addEventListener("pointerup", (e) => this._onUp(e));
        dom.addEventListener("pointercancel", (e) => this._onUp(e));
        dom.addEventListener("wheel", (e) => this._onWheel(e), { passive: false });
        dom.addEventListener("dblclick", (e) => {
            if (this._ground(e.clientX, e.clientY)) this._flyIn(this._hit);
        });
        dom.addEventListener("contextmenu", (e) => e.preventDefault());
        this.update();
    }

    // Animates to state {x, y, dist, az, tilt}; az takes the short way round.
    flyTo(s, ms) {
        const f = this.from;
        f.x = this.target.x; f.y = this.target.y;
        f.dist = this.dist; f.az = this.az; f.tilt = this._eff;
        Object.assign(this.to, s);
        let d = this.to.az - f.az;
        d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
        this.to.az = f.az + d;
        if (ms > 0) this.anim = { t0: performance.now(), ms };
        else { this.anim = null; this._apply(this.to, 1); }
    }

    update(now = performance.now()) {
        const dt = Math.min(100, now - this._t);
        this._t = now;
        if (this._twoDirty) this._moveTwo();
        if (this.anim) {
            const k = Math.min(1, (now - this.anim.t0) / this.anim.ms);
            this._apply(this.to, k * k * (3 - 2 * k));
            if (k === 1) this.anim = null;
        }
        const z = this._zoom;
        if (z) {
            const k = 1 - Math.pow(1 - ZOOM_EASE, dt / 16);
            this.dist *= Math.pow(z.goal / this.dist, k);
            if (Math.abs(Math.log(z.goal / this.dist)) < 1e-3) {
                this.dist = z.goal;
                this._zoom = null;
            }
            this._place();
            if (z.has && this._ground(z.x, z.y)) {
                this.target.x += z.gx - this._hit.x;
                this.target.y += z.gy - this._hit.y;
            }
        }
        this._place();
    }

    _place() {
        this._clamp();
        const c = Math.cos(this._eff);
        this.camera.position.set(
            this.target.x + this.dist * c * Math.cos(this.az),
            this.target.y + this.dist * c * Math.sin(this.az),
            this.dist * Math.sin(this._eff),
        );
        const p = this.camera.position;
        if (p.z < LOW_Z) {
            const x = Math.min(BOUND_X, Math.max(-BOUND_X, p.x));
            const y = Math.min(BOUND_Y, Math.max(-BOUND_Y, p.y));
            this.target.x += x - p.x;
            this.target.y += y - p.y;
            p.x = x;
            p.y = y;
        }
        this.camera.up.set(0, 0, 1);
        this.camera.lookAt(this.target);
        this.camera.updateMatrixWorld();
    }

    _apply(b, e) {
        const a = this.from;
        this.target.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e, 0);
        this.dist = a.dist + (b.dist - a.dist) * e;
        this.az = a.az + (b.az - a.az) * e;
        this.tilt = a.tilt + (b.tilt - a.tilt) * e;
    }

    _clamp() {
        this.dist = Math.min(MAX_DIST, Math.max(MIN_DIST, this.dist));
        const k = Math.min(1, (this.dist - MIN_DIST) / (FLATTEN_DIST - MIN_DIST));
        // tilt is what the user chose; it returns once the camera backs out.
        this.tilt = Math.min(TILT_MAX, Math.max(TILT_MIN, this.tilt));
        this._eff = Math.min(this.tilt, TILT_MIN + (TILT_MAX - TILT_MIN) * k);
        this.target.x = Math.min(BOUND_X, Math.max(-BOUND_X, this.target.x));
        this.target.y = Math.min(BOUND_Y, Math.max(-BOUND_Y, this.target.y));
        this.target.z = 0;
    }

    // Writes the ice point under client (x, y) to this._hit; false if none.
    _ground(x, y) {
        const r = this.dom.getBoundingClientRect();
        this._ndc.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        this._ray.setFromCamera(this._ndc, this.camera);
        const ray = this._ray.ray;
        if (!ray.intersectPlane(this._plane, this._hit)) return false;
        return ray.origin.distanceTo(this._hit) < MAX_HIT;
    }

    // Shifts the target so the stored grab point sits under client (x, y).
    _keepUnder(x, y) {
        this._place();
        if (!this._ground(x, y)) return;
        this.target.x += this._grab.x - this._hit.x;
        this.target.y += this._grab.y - this._hit.y;
        this._place();
    }

    // Bursts of wheel events share one anchor and one eased goal distance.
    _zoomAt(x, y, factor) {
        this.anim = null;
        let z = this._zoom;
        if (!z || Math.hypot(x - z.x, y - z.y) > TAP_PX) {
            const has = this._ground(x, y);
            z = this._zoom = { x, y, has, gx: this._hit.x, gy: this._hit.y, goal: this.dist };
        }
        z.x = x; z.y = y;
        z.goal = Math.min(MAX_DIST, Math.max(MIN_DIST, z.goal * factor));
    }

    _flyIn(p) {
        const dist = Math.max(MIN_DIST, this.dist * 0.4);
        this.flyTo({ x: p.x, y: p.y, dist, az: this.az, tilt: this.tilt }, 400);
    }

    _onDown(e) {
        this.anim = null;
        this._zoom = null;
        this.dom.setPointerCapture(e.pointerId);
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this._pointers.size === 2) this._startTwo();
        if (this._pointers.size > 1) return;
        const touch = e.pointerType === "touch";
        this._arm(e.clientX, e.clientY, touch ? TOUCH_SLOP : DRAG_PX);
        this._canTap = touch;
        this._mode = e.button === 2 || e.ctrlKey ? "pan" : "rotate";
        if (this._mode === "pan") {
            if (this._ground(e.clientX, e.clientY)) this._grab.copy(this._hit);
            else this._mode = null;
        }
    }

    // Holds the view until the pointer travels `slop` px from (x, y).
    _arm(x, y, slop) {
        this._downX = x;
        this._downY = y;
        this._slop = slop;
        this._moved = false;
    }

    _onMove(e) {
        const p = this._pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        // The browser reports each finger in its own event. Reading the pair
        // between the two events would look like a pinch, so update() reads it
        // once per frame.
        if (this._pointers.size >= 2) { this._twoDirty = true; return; }
        const was = this._moved;
        if (Math.hypot(e.clientX - this._downX, e.clientY - this._downY) > this._slop) this._moved = true;
        // Imperfect fingers jiggle; hold the view until the drag is deliberate.
        if (!this._moved) return;
        // Re-grab where the slop ended so the view starts moving from here, not jumps.
        if (!was && this._mode === "pan") {
            if (this._ground(e.clientX, e.clientY)) this._grab.copy(this._hit);
            return;
        }
        if (this._mode === "pan") this._keepUnder(e.clientX, e.clientY);
        else if (this._mode === "rotate") {
            const { clientWidth: w, clientHeight: h } = this.dom;
            // A portrait phone is too narrow to turn far at the height's scale.
            const span = e.pointerType === "touch" ? Math.min(w, h) : h;
            this.az -= dx / span * Math.PI;
            this.tilt = this._eff + dy / h * Math.PI;
            this.update();
        }
    }

    _onUp(e) {
        if (!this._pointers.has(e.pointerId)) return;
        if (this._twoDirty) this._moveTwo();
        this._pointers.delete(e.pointerId);
        const left = this._pointers.size;
        if (left >= 2) this._startTwo();
        else if (left === 1) {
            const q = this._pointers.values().next().value;
            this._mode = "rotate";
            this._arm(q.x, q.y, LIFT_SLOP);
        } else {
            if (e.type === "pointerup" && this._canTap && !this._moved) this._tap(e);
            this._mode = null;
        }
    }

    _tap(e) {
        const t = this._lastTap;
        const now = performance.now();
        if (now - t.t < TAP_MS && Math.hypot(e.clientX - t.x, e.clientY - t.y) < TAP_PX) {
            t.t = -1e9;
            if (this._ground(e.clientX, e.clientY)) this._flyIn(this._hit);
            return;
        }
        t.t = now; t.x = e.clientX; t.y = e.clientY;
    }

    _twoGeom() {
        const it = this._pointers.values();
        const a = it.next().value;
        const b = it.next().value;
        const g = this._g;
        g.mx = (a.x + b.x) / 2;
        g.my = (a.y + b.y) / 2;
        g.len = Math.hypot(b.x - a.x, b.y - a.y);
        return g;
    }

    _startTwo() {
        this._mode = "two";
        this._canTap = false;
        this._twoDirty = false;
        Object.assign(this._two, this._twoGeom(), { accX: 0, accY: 0, accLen: 0, pan: false, pinch: false });
    }

    _moveTwo() {
        this._twoDirty = false;
        const g = this._twoGeom();
        const s = this._two;
        const dx = g.mx - s.mx;
        const dy = g.my - s.my;
        s.accX += dx;
        s.accY += dy;
        s.accLen += g.len - s.len;
        if (Math.abs(s.accLen) > PINCH_SLOP) s.pinch = true;
        if (s.pinch || Math.hypot(s.accX, s.accY) > TOUCH_SLOP) s.pan = true;
        if (s.pan) {
            const held = this._ground(s.mx, s.my)
                && this._hit.distanceTo(this.camera.position) < this.dist * FAR_GRAB;
            if (held) this._grab.copy(this._hit);
            // Raw 1:1 pinch ratio felt too fast on phones.
            if (s.pinch && g.len > 1 && s.len > 1) this.dist *= Math.pow(s.len / g.len, 0.6);
            if (held) this._keepUnder(g.mx, g.my);
            else this._slide(dx, dy);
        }
        s.mx = g.mx; s.my = g.my; s.len = g.len;
    }

    // Moves by screen pixels, for drags on the sky where there is no ice to hold.
    _slide(dx, dy) {
        const k = 2 * this.dist * Math.tan(this.camera.fov * DEG / 2) / this.dom.clientHeight;
        const c = Math.cos(this.az);
        const s = Math.sin(this.az);
        this.target.x += (s * dx - c * dy) * k;
        this.target.y += (-c * dx - s * dy) * k;
        this._place();
    }

    _onWheel(e) {
        e.preventDefault();
        let d = e.deltaY;
        if (e.deltaMode === 1) d *= 16;
        else if (e.deltaMode === 2) d *= this.dom.clientHeight;
        // Trackpad pinch arrives as ctrl+wheel with small deltas.
        const k = e.ctrlKey ? 0.01 : 0.0015;
        this._zoomAt(e.clientX, e.clientY, Math.exp(Math.max(-1, Math.min(1, d * k))));
    }
}
