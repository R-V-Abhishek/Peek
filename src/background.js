// Entry points (shortcut, toolbar button, context menu) → capture → overlay or fallback tab.

const RESTRICTED_MESSAGE = "Firefox doesn't allow extensions on this page.";

async function notify(message) {
  await browser.notifications.create({
    type: "basic",
    iconUrl: browser.runtime.getURL("icons/peek.svg"),
    title: "Peek",
    message,
  });
}

// storage.session, because the event page unloads when idle. One key per mark so concurrent marks don't race.
peekRecordTiming = (label, at) => {
  console.info(`Peek timing ${label} ${at}`);
  return browser.storage.session.set({ [`timing:${at}:${label}`]: at });
};

function newId() {
  return crypto.randomUUID();
}

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Firefox reports per-frame injection failures in result.error instead of rejecting.
async function inject(tab, details) {
  const [result] = await browser.scripting.executeScript({ target: { tabId: tab.id }, ...details });
  if (!result || result.error) throw result?.error ?? new Error("injection returned no result");
}

// select: optional promise of a viewport box ({x, y, w, h}) to start the overlay with, or null.
async function startPeek(tab, select = null) {
  peekMark("click");
  // Inject the overlay script and load settings while the screenshot is taken. The script only defines
  // window.__peek and draws nothing until start(), so it can't show up in the capture.
  const injected = inject(tab, { files: ["src/overlay/overlay.js"] }).then(
    () => null,
    (error) => error,
  );
  const settings = peekLoadSettings();
  let shot;
  try {
    shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  } catch (error) {
    console.warn("Peek: capture failed", error);
    await notify(RESTRICTED_MESSAGE);
    return;
  }
  peekMark("captured");

  try {
    const injectError = await injected;
    if (injectError) throw injectError;
    peekMark("injected");
    await inject(tab, {
      func: (s, cfg, opts) => window.__peek.start(s, cfg, opts),
      args: [shot, await settings, { select: await select }],
    });
  } catch (error) {
    // Restricted page (about:, AMO, PDF viewer, reader view): select on the screenshot in our own tab.
    console.info("Peek: overlay injection blocked, using fallback tab", error.message);
    const id = newId();
    await browser.storage.session.set({ [`shot:${id}`]: shot });
    await browser.tabs.create({
      url: browser.runtime.getURL(`src/capture/capture.html?id=${id}`),
      index: tab.index + 1,
      windowId: tab.windowId,
      ...((await peekCanSetOpener) && { openerTabId: tab.id }),
    });
  }
}

async function search(dataUrl, engine, senderTab, closeSender) {
  peekMark("search-received");
  const id = newId();
  await browser.storage.session.set({ [`img:${id}`]: dataUrl });
  await peekOpenResults(senderTab, id, engine);
  peekMark("tab-opened");
  if (closeSender && senderTab) await browser.tabs.remove(senderTab.id);
}

async function take(key) {
  const stored = await browser.storage.session.get(key);
  await browser.storage.session.remove(key);
  return stored[key] ?? null;
}

browser.runtime.onMessage.addListener((message, sender) => {
  switch (message.type) {
    case "search":
      return search(message.dataUrl, message.engine, sender.tab, message.closeSender === true);
    case "take":
      return take(message.key);
    case "timing":
      return peekTiming.then((on) => on && peekRecordTiming(message.label, message.at));
    case "openOptions":
      return browser.runtime.openOptionsPage();
    default:
      return undefined;
  }
});

// ---- Triggers ----

// Firefox for Android has no commands or menus API; there the action is the only trigger.
if (browser.commands) {
  browser.commands.onCommand.addListener(async (command, tab) => {
    if (command !== "peek") return;
    await startPeek(tab ?? (await activeTab()));
  });
}

browser.action.onClicked.addListener((tab) => startPeek(tab));

// ---- Context menus ----

if (browser.menus) {
  // Runs in every frame: the right-clicked element's box (only in the frame it was clicked in), and where this
  // frame's child frames show their content, keyed by frame id. Boxes are relative to this frame's viewport.
  function describeFrame(targetFrameId, elementId) {
    const box = (r) => ({ x: r.x, y: r.y, w: r.width, h: r.height });
    let target = null;
    if (browser.runtime.getFrameId(window) === targetFrameId) {
      // Content scripts get menus.getTargetElement only with the "menus" permission, not "contextMenus".
      const el = browser.menus.getTargetElement(elementId);
      target = el ? box(el.getBoundingClientRect()) : null;
    }
    const frames = {};
    for (const el of document.querySelectorAll("iframe, frame")) {
      const id = browser.runtime.getFrameId(el);
      if (id < 0) continue;
      // The content box: inside the border and padding.
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const pl = parseFloat(s.paddingLeft);
      const pt = parseFloat(s.paddingTop);
      frames[id] = {
        x: r.x + el.clientLeft + pl,
        y: r.y + el.clientTop + pt,
        w: el.clientWidth - pl - parseFloat(s.paddingRight),
        h: el.clientHeight - pt - parseFloat(s.paddingBottom),
      };
    }
    return { target, frames };
  }

  // The right-clicked image's box in the top viewport, cut to what its frames show, or null when it or a frame
  // between it and the top page can't be scripted. Ignores CSS transforms on frames.
  async function imageBox(tab, info) {
    if (info.targetElementId === undefined) return null;
    try {
      const results = await browser.scripting.executeScript({
        target: info.frameId === 0 ? { tabId: tab.id } : { tabId: tab.id, allFrames: true },
        args: [info.frameId, info.targetElementId],
        func: describeFrame,
      });
      const ok = results.filter((r) => r.result && !r.error);
      let box = ok.find((r) => r.frameId === info.frameId)?.result.target;
      // Walk up: find the frame that contains the current one and move the box into its coordinates.
      for (let frameId = info.frameId; box && frameId !== 0; ) {
        const parent = ok.find((r) => frameId in r.result.frames);
        if (!parent) return null;
        const f = parent.result.frames[frameId];
        const x = Math.max(f.x, f.x + box.x);
        const y = Math.max(f.y, f.y + box.y);
        const right = Math.min(f.x + f.w, f.x + box.x + box.w);
        const bottom = Math.min(f.y + f.h, f.y + box.y + box.h);
        box = { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
        frameId = parent.frameId;
      }
      return box ?? null;
    } catch (error) {
      console.info("Peek: no image box, opening the overlay without one", error.message);
      return null;
    }
  }

  async function buildMenus() {
    await browser.menus.removeAll();
    const { engine } = await peekLoadSettings();
    browser.menus.create({
      id: "peek-page",
      title: "Search with Peek",
      contexts: ["page", "image", "link", "selection", "video", "frame", "editable"],
    });
    browser.menus.create({ id: "peek-image", title: "Search image with Peek", contexts: ["image"] });
    for (const [id, def] of Object.entries(PEEK_ENGINES)) {
      browser.menus.create({
        id: `engine:${id}`,
        title: def.label,
        type: "radio",
        checked: id === engine,
        contexts: ["action"],
      });
    }
    browser.menus.create({ id: "sep", type: "separator", contexts: ["action"] });
    browser.menus.create({ id: "peek-settings", title: "Settings", contexts: ["action"] });
  }

  browser.runtime.onInstalled.addListener(buildMenus);
  browser.runtime.onStartup.addListener(buildMenus);

  browser.menus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "peek-page") {
      await startPeek(tab);
    } else if (info.menuItemId === "peek-image") {
      await startPeek(tab, imageBox(tab, info));
    } else if (info.menuItemId === "peek-settings") {
      await browser.runtime.openOptionsPage();
    } else if (typeof info.menuItemId === "string" && info.menuItemId.startsWith("engine:")) {
      await browser.storage.sync.set({ engine: info.menuItemId.slice("engine:".length) });
    }
  });

  // Two items in one menu would be grouped into a "Peek" submenu, so on images show only the image item.
  browser.menus.onShown.addListener(async (info) => {
    const onImage = info.contexts.includes("image");
    await browser.menus.update("peek-page", { visible: !onImage });
    browser.menus.refresh();
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.engine) return;
    const selected = changes.engine.newValue ?? PEEK_DEFAULT_ENGINE;
    for (const id of Object.keys(PEEK_ENGINES)) {
      browser.menus.update(`engine:${id}`, { checked: id === selected });
    }
  });
}
