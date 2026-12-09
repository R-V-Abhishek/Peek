// Settings live in storage.sync. Keys and allowed values:
//   engine:        key of PEEK_ENGINES
//   releaseAction: "search" (search instantly on release) | "toolbar" (adjust the box, then Search / Copy).
//                  Defaults to "toolbar" on Android, where a finger rarely draws the box right first time.
//   motion:        "system" (follow prefers-reduced-motion) | "reduced" | "full"
const PEEK_SETTING_DEFAULTS = Object.freeze({
  engine: PEEK_DEFAULT_ENGINE,
  releaseAction: "search",
  motion: "system",
});

// Asked once per page load; each call is a round trip to the parent process.
const peekOs = browser.runtime.getPlatformInfo().then((info) => info.os);

async function peekLoadSettings() {
  const os = await peekOs;
  const defaults = { ...PEEK_SETTING_DEFAULTS, releaseAction: os === "android" ? "toolbar" : "search" };
  const stored = await browser.storage.sync.get(defaults);
  if (!(stored.engine in PEEK_ENGINES)) stored.engine = PEEK_DEFAULT_ENGINE;
  stored.timing = await peekTiming; // read by the overlay, not stored
  return stored;
}

// Development installs (web-ext run, about:debugging) record timing marks from the background, overlay and
// upload page as storage.session keys "timing:<ms>:<label>", compared by timestamp. Read them from the
// background console, or over remote debugging on Android, where console output doesn't reach logcat.
// See docs/optimizations.md.
const peekTiming = Promise.resolve(browser.management?.getSelf()).then(
  (self) => self?.installType === "development",
  () => false,
);

// Pages send marks to the background; background.js replaces this to record them directly.
let peekRecordTiming = (label, at) => browser.runtime.sendMessage({ type: "timing", label, at }).catch(() => {});

function peekMark(label) {
  const at = Date.now();
  peekTiming.then((on) => on && peekRecordTiming(label, at));
}
