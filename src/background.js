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

async function startPeek(tab) {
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
    await inject(tab, { func: (s, cfg) => window.__peek.start(s, cfg), args: [shot, await settings] });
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

// Firefox for Android has no commands or contextMenus API; there the action is the only trigger.
if (browser.commands) {
  browser.commands.onCommand.addListener(async (command, tab) => {
    if (command !== "peek") return;
    await startPeek(tab ?? (await activeTab()));
  });
}

browser.action.onClicked.addListener((tab) => startPeek(tab));

// ---- Context menus ----

if (browser.contextMenus) {
  async function buildMenus() {
    await browser.contextMenus.removeAll();
    const { engine } = await peekLoadSettings();
    browser.contextMenus.create({
      id: "peek-page",
      title: "Search with Peek",
      contexts: ["page", "image", "link", "selection", "video", "frame", "editable"],
    });
    for (const [id, def] of Object.entries(PEEK_ENGINES)) {
      browser.contextMenus.create({
        id: `engine:${id}`,
        title: def.label,
        type: "radio",
        checked: id === engine,
        contexts: ["action"],
      });
    }
    browser.contextMenus.create({ id: "sep", type: "separator", contexts: ["action"] });
    browser.contextMenus.create({ id: "peek-settings", title: "Settings", contexts: ["action"] });
  }

  browser.runtime.onInstalled.addListener(buildMenus);
  browser.runtime.onStartup.addListener(buildMenus);

  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "peek-page") {
      await startPeek(tab);
    } else if (info.menuItemId === "peek-settings") {
      await browser.runtime.openOptionsPage();
    } else if (typeof info.menuItemId === "string" && info.menuItemId.startsWith("engine:")) {
      await browser.storage.sync.set({ engine: info.menuItemId.slice("engine:".length) });
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes.engine) return;
    const selected = changes.engine.newValue ?? PEEK_DEFAULT_ENGINE;
    for (const id of Object.keys(PEEK_ENGINES)) {
      browser.contextMenus.update(`engine:${id}`, { checked: id === selected });
    }
  });
}
