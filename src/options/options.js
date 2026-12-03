const engineSelect = document.getElementById("engine");
for (const [id, engine] of Object.entries(PEEK_ENGINES)) {
  engineSelect.append(new Option(engine.verified ? engine.label : `${engine.label} (experimental)`, id));
}

const fields = ["engine", "releaseAction", "motion"].map((key) => document.getElementById(key));

async function render() {
  const settings = await peekLoadSettings();
  for (const field of fields) field.value = settings[field.id];
}

for (const field of fields) {
  field.addEventListener("change", () => browser.storage.sync.set({ [field.id]: field.value }));
}
browser.storage.onChanged.addListener((_, area) => area === "sync" && render());

(async () => {
  await render();
  const button = document.getElementById("shortcut");
  if (!browser.commands) {
    button.closest(".row").style.display = "none"; // Firefox for Android has no keyboard shortcuts.
    return;
  }
  const [command] = (await browser.commands.getAll()).filter((c) => c.name === "peek");
  document.getElementById("shortcut-key").textContent = command?.shortcut || "Not set";
  if (browser.commands.openShortcutSettings) {
    button.addEventListener("click", () => browser.commands.openShortcutSettings());
  } else {
    button.disabled = true;
    document.getElementById("shortcut-help").textContent =
      "Change it in about:addons → ⚙ → Manage Extension Shortcuts.";
  }
})();
