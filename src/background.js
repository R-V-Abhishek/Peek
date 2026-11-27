// Entry points (shortcut, toolbar button, context menu) → capture → overlay or fallback tab.

const RESTRICTED_MESSAGE = "Firefox doesn't allow extensions on this page.";

async function notify(message) {
  await browser.notifications.create({
    type: "basic",
    iconUrl: browser.runtime.getURL("icons/glance.svg"),
    title: "Glance",
    message,
  });
}

function newId() {
  return crypto.randomUUID();
}

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function startGlance(tab) {
  let shot;
  try {
    shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  } catch (error) {
    console.warn("Glance: capture failed", error);
    await notify(RESTRICTED_MESSAGE);
    return;
  }
  const settings = await glanceLoadSettings();

  // Firefox reports per-frame injection failures in result.error instead of rejecting.
  const inject = async (details) => {
    const [result] = await browser.scripting.executeScript({ target: { tabId: tab.id }, ...details });
    if (!result || result.error) throw result?.error ?? new Error("injection returned no result");
  };
  try {
    await inject({ files: ["src/overlay/overlay.js"] });
    await inject({ func: (s, cfg) => window.__glance.start(s, cfg), args: [shot, settings] });
  } catch (error) {
    // Restricted page (about:, AMO, PDF viewer, reader view): select on the screenshot in our own tab.
    console.info("Glance: overlay injection blocked, using fallback tab", error.message);
    const id = newId();
    await browser.storage.session.set({ [`shot:${id}`]: shot });
    await browser.tabs.create({
      url: browser.runtime.getURL(`src/capture/capture.html?id=${id}`),
      index: tab.index + 1,
      windowId: tab.windowId,
      openerTabId: tab.id,
    });
  }
}

async function search(dataUrl, engine, senderTab, closeSender) {
  const id = newId();
  await browser.storage.session.set({ [`img:${id}`]: dataUrl });
  await glanceOpenResults(senderTab, id, engine);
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
    case "openOptions":
      return browser.runtime.openOptionsPage();
    default:
      return undefined;
  }
});

// ---- Triggers ----

browser.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "glance") return;
  await startGlance(tab ?? (await activeTab()));
});

browser.action.onClicked.addListener((tab) => startGlance(tab));

// ---- Context menus ----

async function buildMenus() {
  await browser.contextMenus.removeAll();
  const { engine } = await glanceLoadSettings();
  browser.contextMenus.create({
    id: "glance-page",
    title: "Search with Glance",
    contexts: ["page", "image", "link", "selection", "video", "frame", "editable"],
  });
  for (const [id, def] of Object.entries(GLANCE_ENGINES)) {
    browser.contextMenus.create({
      id: `engine:${id}`,
      title: def.label,
      type: "radio",
      checked: id === engine,
      contexts: ["action"],
    });
  }
  browser.contextMenus.create({ id: "sep", type: "separator", contexts: ["action"] });
  browser.contextMenus.create({ id: "glance-settings", title: "Settings", contexts: ["action"] });
}

browser.runtime.onInstalled.addListener(buildMenus);
browser.runtime.onStartup.addListener(buildMenus);

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "glance-page") {
    await startGlance(tab);
  } else if (info.menuItemId === "glance-settings") {
    await browser.runtime.openOptionsPage();
  } else if (typeof info.menuItemId === "string" && info.menuItemId.startsWith("engine:")) {
    await browser.storage.sync.set({ engine: info.menuItemId.slice("engine:".length) });
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes.engine) return;
  const selected = changes.engine.newValue ?? GLANCE_DEFAULT_ENGINE;
  for (const id of Object.keys(GLANCE_ENGINES)) {
    browser.contextMenus.update(`engine:${id}`, { checked: id === selected });
  }
});
