// Settings live in storage.sync. Keys and allowed values:
//   engine:        key of PEEK_ENGINES
//   releaseAction: "search" (search instantly on release) | "toolbar" (show Search / Copy pill)
//   motion:        "system" (follow prefers-reduced-motion) | "reduced" | "full"
const PEEK_SETTING_DEFAULTS = Object.freeze({
  engine: PEEK_DEFAULT_ENGINE,
  releaseAction: "search",
  motion: "system",
});

async function peekLoadSettings() {
  const stored = await browser.storage.sync.get(PEEK_SETTING_DEFAULTS);
  if (!(stored.engine in PEEK_ENGINES)) stored.engine = PEEK_DEFAULT_ENGINE;
  return stored;
}
