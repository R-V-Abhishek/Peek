// Receives the cropped image and hands it to the engine via a top-level form POST,
// so the engine's own cookies/session apply. Shows engine alternatives on failure.
peekMark("upload-loaded");
const params = new URLSearchParams(location.search);
const imageId = params.get("id");
const engineId = params.get("engine") in PEEK_ENGINES ? params.get("engine") : PEEK_DEFAULT_ENGINE;
const engineName = document.getElementById("engine");

function dataUrlToFile(dataUrl) {
  const [head, body] = dataUrl.split(",");
  const type = head.slice(5, head.indexOf(";"));
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], "peek.png", { type });
}

function submit(dataUrl, id) {
  const engine = PEEK_ENGINES[id];
  engineName.textContent = engine.label;
  document.title = `Searching ${engine.label}…`;

  const form = document.createElement("form");
  form.method = "POST";
  form.enctype = "multipart/form-data";
  form.action = engine.action();
  form.hidden = true;
  form.rel = "noreferrer"; // Lens rejects moz-extension:// referrers with 403
  const input = document.createElement("input");
  input.name = engine.field;
  if (engine.encoding === "base64") {
    input.type = "hidden";
    input.value = dataUrl.slice(dataUrl.indexOf(",") + 1);
  } else {
    input.type = "file";
    const transfer = new DataTransfer();
    transfer.items.add(dataUrlToFile(dataUrl));
    input.files = transfer.files;
  }
  form.append(input);
  document.body.append(form);
  peekMark("submit");
  form.submit();
}

function showFallback(dataUrl, message) {
  document.querySelector(".status").hidden = true;
  document.querySelector(".orb").classList.add("idle");
  document.getElementById("error").textContent = message;
  const list = document.getElementById("engines");
  list.replaceChildren();
  for (const [id, engine] of Object.entries(PEEK_ENGINES)) {
    const button = document.createElement("button");
    button.textContent = engine.label;
    if (id === engineId) button.classList.add("current");
    button.addEventListener("click", () => {
      if (!navigator.onLine) return showFallback(dataUrl, "You're offline.");
      document.querySelector(".fallback").hidden = true;
      document.querySelector(".status").hidden = false;
      submit(dataUrl, id);
    });
    list.append(button);
  }
  document.querySelector(".fallback").hidden = false;
}

(async () => {
  engineName.textContent = PEEK_ENGINES[engineId].label;
  // Survives reloads/back navigation: keep the image in this page's session history.
  let dataUrl = sessionStorage.getItem("peek:image");
  if (!dataUrl && imageId) {
    dataUrl = await browser.runtime.sendMessage({ type: "take", key: `img:${imageId}` });
    if (dataUrl) {
      try {
        sessionStorage.setItem("peek:image", dataUrl);
      } catch {
        // Too large for sessionStorage; back-navigation just won't offer a retry.
      }
    }
  }
  peekMark("image-read");
  if (!dataUrl) {
    document.querySelector(".status").textContent = "Nothing to search. Start a new Peek.";
    document.querySelector(".orb").classList.add("idle");
    return;
  }
  // Returning here via Back means the engine page was left: offer alternatives instead of resubmitting.
  if (sessionStorage.getItem("peek:submitted")) {
    showFallback(dataUrl, "Didn't get results?");
    return;
  }
  if (!navigator.onLine) {
    showFallback(dataUrl, "You're offline.");
    return;
  }
  try {
    sessionStorage.setItem("peek:submitted", "1");
  } catch {
    // Ignore; only affects the Back-button retry view.
  }
  try {
    submit(dataUrl, engineId);
  } catch (error) {
    console.error("Peek: submit failed", error);
    showFallback(dataUrl, "Couldn't reach the search engine.");
  }
})();

// Back-navigation restored from bfcache doesn't rerun the script above.
addEventListener("pageshow", (event) => {
  const dataUrl = sessionStorage.getItem("peek:image");
  if (event.persisted && dataUrl) showFallback(dataUrl, "Didn't get results?");
});
