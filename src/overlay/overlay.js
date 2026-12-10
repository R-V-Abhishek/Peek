// Peek selection overlay. Injected into pages (content script) and reused by the
// restricted-page fallback tab. Exposes window.__peek.start(shotDataUrl, settings, options).
// options: contain (fit the whole screenshot), targets (false: no image targets), select (a viewport box to start
// with, as if just drawn), closeAfterSearch, onClose.
(() => {
  if (window.__peek) return;

  const CLICK_SLOP = 4; // px of movement that still counts as a click
  const MIN_SIZE = 8; // px; smaller drags are ignored
  const GRAB = { mouse: 8, touch: 24 }; // px around an edge that grabs it to resize
  // A drag counts as a lasso when its stroke, closed back to the start, encloses at least this share of its bounding
  // box: about 0.79 for a circle and 0.71 for three quarters of one, near 0 for a straight or back-tracked drag and
  // under 0.3 for a strongly bowed one.
  const LASSO_FILL = 0.4;
  const MAX_EDGE = 2048; // px; longest side of the uploaded crop
  // Searches upload JPEG: on the phone a photo crop is about 6× smaller than PNG and encodes faster, with the same
  // Lens results. Copy and Save keep lossless PNG, also the clipboard image format. See docs/optimizations.md.
  const SEARCH_FORMAT = { type: "image/jpeg", quality: 0.9 };
  const PNG_FORMAT = { type: "image/png" };
  const IS_MAC = /Mac/.test(navigator.platform);
  const IS_TOUCH = matchMedia("(pointer: coarse)").matches;

  const CSS = `
:host { all: initial; }
.root {
  --dim: rgb(8 8 14 / 0.46);
  --violet: #8b5cf6; --cyan: #22d3ee; --amber: #fbbf24;
  --surface: rgb(255 255 255 / 0.86); --ink: #17171c; --ink-soft: #55556a;
  --line: rgb(0 0 0 / 0.08);
  position: fixed; inset: 0; cursor: crosshair; user-select: none;
  font: 500 13px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased; overflow: hidden; touch-action: none;
}
@media (prefers-color-scheme: dark) {
  .root { --surface: rgb(28 28 36 / 0.86); --ink: #f2f2f7; --ink-soft: #a1a1b5; --line: rgb(255 255 255 / 0.1); }
}
.shot { position: absolute; pointer-events: none; }
.dim { position: absolute; inset: 0; background: var(--dim); transition: opacity 160ms ease; }
.has-sel .dim { opacity: 0; }
.shimmer {
  position: absolute; inset: 0; pointer-events: none; opacity: 0;
  background: linear-gradient(105deg, transparent 30%, rgb(139 92 246 / 0.22) 42%,
    rgb(34 211 238 / 0.26) 50%, rgb(251 191 36 / 0.2) 58%, transparent 70%);
  transform: translateX(-100%);
}
.motion .shimmer { animation: sweep 420ms cubic-bezier(.3,.7,.2,1) 40ms both; }
@keyframes sweep { 0% { opacity: 1; transform: translateX(-100%); } 85% { opacity: 1; } 100% { opacity: 0; transform: translateX(100%); } }

.target {
  position: absolute; pointer-events: none; border-radius: 10px; opacity: 0;
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.9), 0 0 18px 2px rgb(34 211 238 / 0.55);
  transition: opacity 120ms ease;
}
.target.on { opacity: 1; }
.motion .target { transition: opacity 120ms ease, left 120ms ease, top 120ms ease, width 120ms ease, height 120ms ease; }

.sel {
  position: absolute; display: none; border-radius: 12px; pointer-events: none;
  box-shadow: 0 0 0 200vmax var(--dim), 0 0 28px 4px rgb(139 92 246 / 0.45);
}
.has-sel .sel { display: block; }
.ring {
  position: absolute; inset: -2px; border-radius: 14px; padding: 2.5px;
  background: conic-gradient(from var(--peek-angle, 0deg), var(--violet), var(--cyan), var(--amber), var(--violet));
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
.motion .ring { animation: spin 2.6s linear infinite; }
@keyframes spin { to { --peek-angle: 360deg; } }
.motion .sel.sending { animation: pulse 220ms cubic-bezier(.2,.9,.3,1.4) both; }
@keyframes pulse { 50% { transform: scale(1.025); } 100% { transform: scale(1); } }

.stroke { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.stroke path {
  fill: none; stroke: #fff; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round;
  filter: drop-shadow(0 0 4px var(--violet)) drop-shadow(0 0 10px var(--cyan));
}
.motion .stroke { transition: opacity 180ms ease; }
.stroke.off { opacity: 0; }

.handle {
  position: absolute; display: none; width: 14px; height: 14px; margin: -7px; border-radius: 50%;
  background: #fff; box-shadow: 0 0 0 2px var(--violet), 0 1px 6px rgb(0 0 0 / 0.4);
}
.adjust .handle { display: block; }
.nw { left: 0; top: 0; } .ne { left: 100%; top: 0; } .sw { left: 0; top: 100%; } .se { left: 100%; top: 100%; }

.closing { transition: opacity 200ms ease 120ms; opacity: 0; }

.pill {
  position: absolute; display: flex; align-items: center; gap: 4px; padding: 6px;
  background: var(--surface); color: var(--ink); border-radius: 999px;
  box-shadow: 0 0 0 1px var(--line), 0 8px 28px rgb(0 0 0 / 0.28);
  backdrop-filter: blur(14px) saturate(1.4);
}
.hint {
  top: 18px; left: 50%; transform: translateX(-50%); padding: 8px 14px; gap: 10px;
  color: var(--ink-soft); white-space: nowrap; pointer-events: none; opacity: 0;
  transition: opacity 180ms ease;
}
.hint.on { opacity: 1; }
.motion .hint { transition: opacity 180ms ease, transform 260ms cubic-bezier(.2,.9,.3,1.2); transform: translate(-50%, -6px); }
.motion .hint.on { transform: translate(-50%, 0); }
.hint b { color: var(--ink); font-weight: 600; }
.hint kbd { font: inherit; padding: 1px 6px; border-radius: 6px; box-shadow: inset 0 0 0 1px var(--line); }
.dot { width: 3px; height: 3px; border-radius: 50%; background: var(--ink-soft); opacity: 0.6; }

.bar { display: none; cursor: default; }
.bar.on { display: flex; }
.motion .bar.on { animation: pop 200ms cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes pop { from { opacity: 0; transform: translateY(6px) scale(0.96); } }
button {
  all: unset; display: inline-flex; align-items: center; gap: 6px; padding: 7px 13px;
  border-radius: 999px; cursor: pointer; color: var(--ink); font: inherit;
}
button:hover { background: var(--line); }
button:focus-visible { outline: 2px solid var(--cyan); outline-offset: 1px; }
button.primary { color: #fff; background: linear-gradient(120deg, var(--violet), #6d5bf0 45%, #2aa8d8); }
button.primary:hover { filter: brightness(1.08); }
button svg { width: 15px; height: 15px; }

.close {
  top: 14px; right: 14px; padding: 4px; cursor: default; opacity: 0; transition: opacity 180ms ease;
}
.close.on { opacity: 1; }
.close button { padding: 8px; }
.close svg { width: 18px; height: 18px; }
.has-sel .close, .closing .close { opacity: 0; pointer-events: none; }

.toast {
  left: 50%; bottom: 28px; transform: translateX(-50%); padding: 9px 16px; opacity: 0;
  pointer-events: none; transition: opacity 160ms ease;
}
.toast.on { opacity: 1; }
`;

  const ICON_SEARCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>`;
  const ICON_CLOSE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
  const ICON_SAVE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/></svg>`;
  const ICON_COPY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/></svg>`;

  // Animate the ring's conic angle. @property is ignored inside shadow roots, so register globally.
  try {
    CSS.registerProperty?.({ name: "--peek-angle", syntax: "<angle>", inherits: false, initialValue: "0deg" });
  } catch {
    // Already registered by an earlier injection.
  }

  let session = null;

  function wantsMotion(setting) {
    if (setting === "full") return true;
    if (setting === "reduced") return false;
    return !matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // Visible images/videos/canvases at freeze time, clipped to the viewport.
  function collectTargets() {
    const vw = innerWidth;
    const vh = innerHeight;
    const out = [];
    for (const el of document.querySelectorAll("img, video, canvas, picture, svg:not(svg svg)")) {
      if (out.length >= 400) break;
      const r = el.getBoundingClientRect();
      const left = Math.max(0, r.left);
      const top = Math.max(0, r.top);
      const right = Math.min(vw, r.right);
      const bottom = Math.min(vh, r.bottom);
      if (right - left < 32 || bottom - top < 32) continue;
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      out.push({ x: left, y: top, w: right - left, h: bottom - top });
    }
    return out;
  }

  function targetAt(targets, x, y) {
    let best = null;
    for (const t of targets) {
      if (x < t.x || y < t.y || x > t.x + t.w || y > t.y + t.h) continue;
      if (!best || t.w * t.h < best.w * best.h) best = t;
    }
    return best;
  }

  // ---- Geometry (pure; tested in test/overlay.test.mjs). Boxes are {x, y, w, h} in viewport px. ----

  // Where the screenshot is drawn. On desktop it matches the viewport exactly. Firefox for Android also captures
  // the area behind the dynamic toolbar below the viewport, so in a page fill the width, anchor at the top and let
  // the extra hang off the bottom. contain (the fallback tab, or a screenshot too short to fill) fits it whole.
  function fitShot(bw, bh, vw, vh, contain) {
    const whole = contain || bh * (vw / bw) < vh;
    const fit = whole ? Math.min(vw / bw, vh / bh) : vw / bw;
    const w = bw * fit;
    const h = bh * fit;
    return { x: (vw - w) / 2, y: whole ? (vh - h) / 2 : 0, w, h, scale: 1 / fit };
  }

  function clampTo(bounds, r) {
    const x = Math.max(bounds.x, r.x);
    const y = Math.max(bounds.y, r.y);
    const right = Math.min(bounds.x + bounds.w, r.x + r.w);
    const bottom = Math.min(bounds.y + bounds.h, r.y + r.h);
    return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
  }

  // Which part of rect is at (x, y) within tol px: its edges ({l, r, t, b}) to resize, "move", or null.
  function grabAt(rect, x, y, tol) {
    const right = rect.x + rect.w;
    const bottom = rect.y + rect.h;
    if (x < rect.x - tol || x > right + tol || y < rect.y - tol || y > bottom + tol) return null;
    let l = Math.abs(x - rect.x) <= tol;
    let r = Math.abs(x - right) <= tol;
    let t = Math.abs(y - rect.y) <= tol;
    let b = Math.abs(y - bottom) <= tol;
    if (l && r) [l, r] = [x - rect.x < right - x, x - rect.x >= right - x];
    if (t && b) [t, b] = [y - rect.y < bottom - y, y - rect.y >= bottom - y];
    if (l || r || t || b) return { l, r, t, b };
    return x > rect.x && x < right && y > rect.y && y < bottom ? "move" : null;
  }

  function grabCursor(grab) {
    if (!grab) return "";
    if (grab === "move") return "move";
    if ((grab.l && grab.t) || (grab.r && grab.b)) return "nwse-resize";
    if ((grab.r && grab.t) || (grab.l && grab.b)) return "nesw-resize";
    return grab.l || grab.r ? "ew-resize" : "ns-resize";
  }


  // start moved ("move") or resized by its grabbed edges by (dx, dy), kept inside bounds.
  function adjustBox(start, grab, dx, dy, bounds) {
    if (grab === "move") {
      return {
        x: Math.min(Math.max(bounds.x, start.x + dx), bounds.x + bounds.w - start.w),
        y: Math.min(Math.max(bounds.y, start.y + dy), bounds.y + bounds.h - start.h),
        w: start.w,
        h: start.h,
      };
    }
    const { l, r, t, b } = grab;
    const x1 = start.x + (l ? dx : 0);
    const x2 = start.x + start.w + (r ? dx : 0);
    const y1 = start.y + (t ? dy : 0);
    const y2 = start.y + start.h + (b ? dy : 0);
    return clampTo(bounds, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
  }

  // A new drag's stroke: its bounding box and twice its signed area (shoelace sum), kept as points arrive.
  function newLasso(x, y) {
    return { left: x, top: y, right: x, bottom: y, last: [x, y], cross: 0, d: `M${x} ${y}` };
  }

  function extendLasso(l, x, y) {
    l.cross += l.last[0] * y - x * l.last[1];
    l.last = [x, y];
    l.left = Math.min(l.left, x);
    l.top = Math.min(l.top, y);
    l.right = Math.max(l.right, x);
    l.bottom = Math.max(l.bottom, y);
    l.d += `L${x} ${y}`;
  }

  // The stroke's bounding box if it loops around something, else null (a corner-to-corner box drag).
  function lassoBox(l, x0, y0) {
    const w = l.right - l.left;
    const h = l.bottom - l.top;
    const area = Math.abs(l.cross + l.last[0] * y0 - x0 * l.last[1]) / 2;
    if (w < MIN_SIZE || h < MIN_SIZE || area < LASSO_FILL * w * h) return null;
    return { x: l.left, y: l.top, w, h };
  }

  function place(el, r) {
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(",");
    const type = dataUrl.slice(5, dataUrl.indexOf(";"));
    return new Blob([Uint8Array.fromBase64(dataUrl.slice(comma + 1))], { type });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function start(shotUrl, settings, options = {}) {
    if (session) return;
    // Mirrors peekMark() in settings.js, which isn't loaded in content scripts.
    const mark = (label) =>
      settings.timing && browser.runtime.sendMessage({ type: "timing", label, at: Date.now() }).catch(() => {});
    mark("overlay-start");
    // Decode once: the ImageBitmap is shown on a canvas and cropped from. (Decoding from bytes, not an <img>,
    // keeps crops untainted in a content script.)
    const bitmap = await createImageBitmap(dataUrlToBlob(shotUrl));
    const shot = document.createElement("canvas");
    shot.width = bitmap.width;
    shot.height = bitmap.height;
    shot.getContext("2d").drawImage(bitmap, 0, 0);
    mark("decoded");

    const vw = innerWidth;
    const vh = innerHeight;
    const display = fitShot(bitmap.width, bitmap.height, vw, vh, options.contain === true);
    const scale = display.scale; // display px → screenshot px

    const targets = options.targets === false ? [] : collectTargets();
    mark(`targets(${targets.length})`);

    const host = document.createElement("peek-overlay");
    host.setAttribute("style", "all: initial; position: fixed; inset: 0; z-index: 2147483647;");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const root = document.createElement("div");
    root.className = `root${wantsMotion(settings.motion) ? " motion" : ""}`;
    const altKey = IS_MAC ? "⌥" : "Alt";
    // Touch devices have no Alt or Esc: the close button cancels instead.
    const hintParts = [
      "<span><b>Drag</b> or <b>circle</b> to search</span>",
      ...(targets.length ? [`<span><b>${IS_TOUCH ? "Tap" : "Click"}</b> an image</span>`] : []),
      ...(IS_TOUCH ? [] : [`<span>hold <kbd>${altKey}</kbd> to copy</span>`, "<span><kbd>Esc</kbd></span>"]),
    ];
    // Static markup only (no page data); parsed off-document instead of innerHTML.
    const markup = `
      <div class="dim"></div>
      <div class="shimmer"></div>
      <div class="target"></div>
      <div class="sel"><div class="ring"></div><i class="handle nw"></i><i class="handle ne"></i><i class="handle sw"></i><i class="handle se"></i></div>
      <svg class="stroke off"><path/></svg>
      <div class="pill hint">${hintParts.join('<span class="dot"></span>')}</div>
      <div class="pill close"><button data-act="close" aria-label="Cancel" title="Cancel">${ICON_CLOSE}</button></div>
      <div class="pill bar"><button class="primary" data-act="search">${ICON_SEARCH}Search</button><button data-act="copy">${ICON_COPY}Copy</button><button data-act="save">${ICON_SAVE}Save</button></div>
      <div class="pill toast"></div>`;
    root.append(...new DOMParser().parseFromString(markup, "text/html").body.childNodes);
    shot.className = "shot";
    place(shot, display);
    root.prepend(shot);
    shadow.append(style, root);
    document.documentElement.append(host);

    const $ = (sel) => root.querySelector(sel);
    const selEl = $(".sel");
    const targetEl = $(".target");
    const hint = $(".hint");
    const bar = $(".bar");
    const toast = $(".toast");
    const closeEl = $(".close");
    const stroke = $(".stroke");
    const strokePath = $(".stroke path");
    requestAnimationFrame(() => {
      mark("visible");
      hint.classList.add("on");
      closeEl.classList.add("on");
    });
    const hintTimer = setTimeout(() => hint.classList.remove("on"), 3200);

    // mode "new" draws a selection; "move"/"resize" adjust the one shown with the Search / Copy bar.
    let drag = null; // {mode, x0, y0, moved, start, edges, lasso}
    let rect = null; // current selection in viewport px
    let busy = false;

    const clamp = (r) => clampTo(display, r);

    function showSelection(r) {
      rect = r;
      place(selEl, r);
      root.classList.add("has-sel");
    }

    function clearSelection() {
      rect = null;
      root.classList.remove("has-sel", "adjust");
      root.style.cursor = "";
      bar.classList.remove("on");
    }

    function showToast(text) {
      toast.textContent = text;
      toast.classList.add("on");
    }

    async function crop(r, format) {
      const sx = (r.x - display.x) * scale;
      const sy = (r.y - display.y) * scale;
      const sw = r.w * scale;
      const sh = r.h * scale;
      const shrink = Math.min(1, MAX_EDGE / Math.max(sw, sh));
      const canvas = new OffscreenCanvas(Math.round(sw * shrink), Math.round(sh * shrink));
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob(format);
      mark(`encoded(${blob.type} ${canvas.width}x${canvas.height} ${blob.size}B)`);
      return blob;
    }

    function close(delay = 0) {
      setTimeout(() => {
        root.classList.add("closing");
        setTimeout(teardown, root.classList.contains("motion") ? 320 : 0);
      }, delay);
    }

    function teardown() {
      clearTimeout(hintTimer);
      removeEventListener("keydown", onKey, true);
      host.remove();
      bitmap.close();
      session = null;
      options.onClose?.();
    }

    async function doSearch(r) {
      busy = true;
      selEl.classList.add("sending");
      mark("search-tapped");
      try {
        const dataUrl = await blobToDataUrl(await crop(r, SEARCH_FORMAT));
        await browser.runtime.sendMessage({
          type: "search",
          dataUrl,
          engine: settings.engine,
          closeSender: options.closeAfterSearch === true,
        });
        close();
      } catch (error) {
        console.error("Peek: search failed", error);
        busy = false;
        showToast("Couldn’t start the search");
      }
    }

    async function doCopy(r) {
      busy = true;
      try {
        const blob = await crop(r, PNG_FORMAT);
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        clearSelection();
        showToast("Copied");
        close(700);
      } catch (error) {
        console.error("Peek: copy failed", error);
        busy = false;
        showToast("Copy failed");
      }
    }

    // A download link needs no downloads permission; the browser saves it like any page download.
    async function doSave(r) {
      busy = true;
      try {
        const url = URL.createObjectURL(await crop(r, PNG_FORMAT));
        const link = document.createElement("a");
        link.href = url;
        const now = new Date().toLocaleString("sv").replace(/\D/g, ""); // local time, "YYYYMMDDhhmmss"
        link.download = `peek-${now.slice(0, 8)}-${now.slice(8)}.png`;
        root.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        close(); // the browser's download prompt or panel takes over
      } catch (error) {
        console.error("Peek: save failed", error);
        busy = false;
        showToast("Save failed");
      }
    }

    function finish(r, alt) {
      if (alt) return doCopy(r);
      if (settings.releaseAction === "toolbar") return showBar(r);
      return doSearch(r);
    }

    function showBar(r) {
      root.classList.add("adjust");
      bar.classList.add("on");
      const bw = bar.offsetWidth;
      const bh = bar.offsetHeight;
      const below = r.y + r.h + 12;
      const top = below + bh <= vh - 8 ? below : Math.max(8, r.y - bh - 12);
      const left = Math.min(Math.max(8, r.x + r.w / 2 - bw / 2), vw - bw - 8);
      bar.style.left = `${left}px`;
      bar.style.top = `${top}px`;
      bar.querySelector(".primary").focus({ focusVisible: false });
    }

    bar.addEventListener("pointerdown", (e) => e.stopPropagation());
    bar.addEventListener("click", (e) => {
      const act = e.target.closest("button")?.dataset.act;
      if (!rect || busy) return;
      if (act === "search") doSearch(rect);
      if (act === "copy") doCopy(rect);
      if (act === "save") doSave(rect);
    });

    closeEl.addEventListener("pointerdown", (e) => e.stopPropagation());
    closeEl.addEventListener("click", () => busy || close());

    // Which part of the adjustable selection is under the pointer.
    function grabbed(x, y, pointerType) {
      if (!rect || !root.classList.contains("adjust")) return null;
      return grabAt(rect, x, y, pointerType === "mouse" ? GRAB.mouse : GRAB.touch);
    }



    root.addEventListener("pointerdown", (e) => {
      if (busy) return;
      if (e.button === 2) return close();
      if (e.button !== 0) return;
      root.setPointerCapture(e.pointerId);
      const grab = grabbed(e.clientX, e.clientY, e.pointerType);
      drag = {
        mode: grab === "move" ? "move" : grab ? "resize" : "new",
        x0: e.clientX,
        y0: e.clientY,
        moved: false,
        start: rect,
        edges: grab,
        lasso: grab ? null : newLasso(e.clientX, e.clientY),
      };
      clearTimeout(hintTimer);
      hint.classList.remove("on");
      bar.classList.remove("on");
    });

    root.addEventListener("pointermove", (e) => {
      if (busy) return;
      if (!drag) {
        if (rect) {
          root.style.cursor = grabCursor(grabbed(e.clientX, e.clientY, e.pointerType));
          return;
        }
        const t = targetAt(targets, e.clientX, e.clientY);
        if (t) place(targetEl, t);
        targetEl.classList.toggle("on", Boolean(t));
        return;
      }
      const dx = e.clientX - drag.x0;
      const dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      drag.moved = true;
      targetEl.classList.remove("on");
      if (drag.mode !== "new") {
        showSelection(adjustBox(drag.start, drag.edges, dx, dy, display));
        return;
      }
      root.classList.remove("adjust");
      extendLasso(drag.lasso, e.clientX, e.clientY);
      strokePath.setAttribute("d", drag.lasso.d);
      stroke.classList.remove("off");
      const box = lassoBox(drag.lasso, drag.x0, drag.y0) ?? {
        x: Math.min(drag.x0, e.clientX),
        y: Math.min(drag.y0, e.clientY),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      showSelection(clamp(box));
    });

    root.addEventListener("pointerup", (e) => {
      if (!drag || busy) return;
      const { mode, moved, start } = drag;
      drag = null;
      stroke.classList.add("off");
      if (mode !== "new") {
        // Tapping the selection or an edge keeps it; too small a result restores the previous one.
        if (!moved || rect.w < MIN_SIZE || rect.h < MIN_SIZE) showSelection(start);
        showBar(rect);
        return;
      }
      if (moved) {
        if (rect && rect.w >= MIN_SIZE && rect.h >= MIN_SIZE) finish(rect, e.altKey);
        else clearSelection();
        return;
      }
      const t = targetAt(targets, e.clientX, e.clientY);
      if (!t) {
        clearSelection();
        return;
      }
      targetEl.classList.remove("on");
      showSelection(clamp(t));
      finish(rect, e.altKey);
    });

    root.addEventListener("contextmenu", (e) => e.preventDefault());
    root.addEventListener("wheel", (e) => e.preventDefault(), { passive: false });

    // Capture-phase so page shortcuts and scrolling never see keys while frozen.
    function onKey(e) {
      if (e.key === "Escape") {
        if (!busy) close();
      } else if (bar.classList.contains("on") && rect && !busy) {
        const buttons = [...bar.querySelectorAll("button")];
        const focused = buttons.indexOf(shadow.activeElement);
        if (e.key === "Enter" || e.key === " ") {
          (buttons[focused] ?? buttons[0]).click();
        } else if (e.key === "Tab" || e.key.startsWith("Arrow")) {
          buttons[(focused + 1) % buttons.length].focus();
        }
      }
      e.preventDefault();
      e.stopPropagation();
    }
    addEventListener("keydown", onKey, true);

    session = { close };

    const preset = options.select && clamp(options.select);
    if (preset && preset.w >= MIN_SIZE && preset.h >= MIN_SIZE) {
      clearTimeout(hintTimer);
      hint.remove();
      showSelection(preset);
      finish(preset, false);
    }
  }

  window.__peek = { start, geometry: { fitShot, clampTo, grabAt, adjustBox, targetAt, newLasso, extendLasso, lassoBox } };
})();
