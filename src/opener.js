// Firefox for Android rejects tabs.create's openerTabId.
const peekCanSetOpener = browser.runtime.getPlatformInfo().then((info) => info.os !== "android");

// Where results open. Kept isolated so a split-view mode can replace it
// once Firefox/Zen expose a split-view extension API.
async function peekOpenResults(sourceTab, imageId, engine) {
  const url = browser.runtime.getURL(
    `src/upload/upload.html?id=${encodeURIComponent(imageId)}&engine=${encodeURIComponent(engine)}`,
  );
  const props = { url, active: true };
  if (sourceTab) {
    props.index = sourceTab.index + 1;
    props.windowId = sourceTab.windowId;
    if (sourceTab.id !== browser.tabs.TAB_ID_NONE && (await peekCanSetOpener)) props.openerTabId = sourceTab.id;
  }
  return browser.tabs.create(props);
}
