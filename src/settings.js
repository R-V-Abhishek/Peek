// Settings live in storage.sync. Keys and allowed values:
//   engine:        key of GLANCE_ENGINES
//   releaseAction: "search" (search instantly on release) | "toolbar" (show Search / Copy pill)
//   motion:        "system" (follow prefers-reduced-motion) | "reduced" | "full"
const GLANCE_SETTING_DEFAULTS = Object.freeze({
  engine: GLANCE_DEFAULT_ENGINE,
  releaseAction: "search",
  motion: "system",
});

async function glanceLoadSettings() {
  const stored = await browser.storage.sync.get(GLANCE_SETTING_DEFAULTS);
  if (!(stored.engine in GLANCE_ENGINES)) stored.engine = GLANCE_DEFAULT_ENGINE;
  return stored;
}
