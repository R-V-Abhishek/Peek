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

async function peekLoadSettings() {
  const { os } = await browser.runtime.getPlatformInfo();
  const defaults = { ...PEEK_SETTING_DEFAULTS, releaseAction: os === "android" ? "toolbar" : "search" };
  const stored = await browser.storage.sync.get(defaults);
  if (!(stored.engine in PEEK_ENGINES)) stored.engine = PEEK_DEFAULT_ENGINE;
  return stored;
}
