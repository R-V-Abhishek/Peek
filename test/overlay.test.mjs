// Geometry of the selection overlay: run with `pnpm test` (node --test, no dependencies).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

// Load the real overlay.js; at load time it only touches these globals.
const sandbox = {
  navigator: { platform: "MacIntel" },
  matchMedia: () => ({ matches: false }),
  CSS: {},
};
sandbox.window = sandbox;
vm.runInNewContext(readFileSync(new URL("../src/overlay/overlay.js", import.meta.url), "utf8"), sandbox);
// Results are built in the sandbox's realm; copy them into this one so deepStrictEqual compares plain objects.
const g = Object.fromEntries(
  Object.entries(sandbox.window.__peek.geometry).map(([name, fn]) => [
    name,
    (...args) => structuredClone(fn(...args)),
  ]),
);
const { lassoBox } = sandbox.window.__peek.geometry;

// Builds a stroke from points the way pointermove does, then asks lassoBox about it.
function stroke(points) {
  const [[x0, y0], ...rest] = points;
  const lasso = sandbox.window.__peek.geometry.newLasso(x0, y0);
  for (const [x, y] of rest) sandbox.window.__peek.geometry.extendLasso(lasso, x, y);
  return structuredClone(lassoBox(lasso, x0, y0));
}

function circle(cx, cy, r, steps = 32, turn = 1) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * 2 * Math.PI * turn;
    return [Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))];
  });
}

test("a circle selects its bounding box", () => {
  assert.deepEqual(stroke(circle(200, 150, 50)), { x: 150, y: 100, w: 100, h: 100 });
});

test("an open loop that doesn't quite close still counts", () => {
  const box = stroke(circle(200, 150, 50, 32, 0.85));
  assert.ok(box, "85% of a circle should be a lasso");
  assert.equal(box.x, 150);
});

test("drawing the circle the other way gives the same box", () => {
  assert.deepEqual(stroke(circle(200, 150, 50).reverse()), { x: 150, y: 100, w: 100, h: 100 });
});

test("a diagonal drag is not a lasso", () => {
  assert.equal(
    stroke(Array.from({ length: 20 }, (_, i) => [10 + i * 10, 10 + i * 8])),
    null,
  );
});

test("a slightly wobbly diagonal drag is not a lasso", () => {
  assert.equal(stroke([[0, 0], [60, 40], [100, 90], [150, 120], [200, 180]]), null);
});

test("a lasso smaller than the minimum selection is ignored", () => {
  assert.equal(stroke(circle(50, 50, 3, 12)), null);
});

test("clampTo keeps a box inside the bounds", () => {
  const bounds = { x: 0, y: 0, w: 100, h: 80 };
  assert.deepEqual(g.clampTo(bounds, { x: -10, y: 70, w: 50, h: 30 }), { x: 0, y: 70, w: 40, h: 10 });
  assert.deepEqual(g.clampTo(bounds, { x: 200, y: 0, w: 10, h: 10 }), { x: 200, y: 0, w: 0, h: 10 });
});

test("fitShot fills the viewport on desktop", () => {
  // 2x screenshot of a 1280x800 viewport.
  assert.deepEqual(g.fitShot(2560, 1600, 1280, 800, false), { x: 0, y: 0, w: 1280, h: 800, scale: 2 });
});

test("fitShot lets Android's extra toolbar area hang off the bottom", () => {
  // Measured on the test phone: 1260x2642 capture, 420x844 viewport.
  const d = g.fitShot(1260, 2642, 420, 844, false);
  assert.deepEqual([d.x, d.y, d.w, d.scale], [0, 0, 420, 3]);
  assert.ok(d.h > 844);
});

test("fitShot letterboxes the fallback tab", () => {
  assert.deepEqual(g.fitShot(2000, 1000, 1000, 1000, true), { x: 0, y: 250, w: 1000, h: 500, scale: 2 });
});

const sel = { x: 100, y: 100, w: 200, h: 100 };

test("grabAt finds edges, corners, the inside and the outside", () => {
  assert.deepEqual(g.grabAt(sel, 102, 150, 8), { l: true, r: false, t: false, b: false });
  assert.deepEqual(g.grabAt(sel, 305, 205, 8), { l: false, r: true, t: false, b: true });
  assert.equal(g.grabAt(sel, 200, 150, 8), "move");
  assert.equal(g.grabAt(sel, 50, 150, 8), null);
});

test("grabAt picks the nearer edge when a small selection is inside the tolerance of both", () => {
  const small = { x: 100, y: 100, w: 20, h: 20 };
  assert.deepEqual(g.grabAt(small, 104, 104, 24), { l: true, r: false, t: true, b: false });
  assert.deepEqual(g.grabAt(small, 116, 116, 24), { l: false, r: true, t: false, b: true });
});

const bounds = { x: 0, y: 0, w: 400, h: 300 };

test("adjustBox moves a selection but stops it at the edge", () => {
  assert.deepEqual(g.adjustBox(sel, "move", 20, -10, bounds), { x: 120, y: 90, w: 200, h: 100 });
  assert.deepEqual(g.adjustBox(sel, "move", 500, 500, bounds), { x: 200, y: 200, w: 200, h: 100 });
});

test("adjustBox resizes from a corner, flips past the opposite edge, and clamps", () => {
  const se = { l: false, r: true, t: false, b: true };
  assert.deepEqual(g.adjustBox(sel, se, 50, 20, bounds), { x: 100, y: 100, w: 250, h: 120 });
  assert.deepEqual(g.adjustBox(sel, se, -250, 0, bounds), { x: 50, y: 100, w: 50, h: 100 });
  assert.deepEqual(g.adjustBox(sel, se, 500, 0, bounds), { x: 100, y: 100, w: 300, h: 100 });
});

test("targetAt picks the smallest image under the pointer", () => {
  const page = { x: 0, y: 0, w: 400, h: 300 };
  const thumb = { x: 50, y: 50, w: 40, h: 40 };
  assert.deepEqual(g.targetAt([page, thumb], 60, 60), thumb);
  assert.deepEqual(g.targetAt([page, thumb], 200, 200), page);
  assert.equal(g.targetAt([thumb], 200, 200), null);
});
