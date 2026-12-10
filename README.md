# Peek

**Circle to Search for Zen and Firefox.** Press a shortcut, drag a box around anything on the page (a product, a plant, a meme, text in an image) and Peek searches it with Google Lens, Bing, Yandex or TinEye. No account, no API key, no tracking.

[![CI](https://github.com/R-V-Abhishek/Peek/actions/workflows/ci.yml/badge.svg)](https://github.com/R-V-Abhishek/Peek/actions/workflows/ci.yml)

## Install

Install Peek from [addons.mozilla.org](https://addons.mozilla.org/firefox/addon/peek-circle-to-search/), on desktop or Firefox for Android. It updates automatically.

The zips on the [GitHub releases](https://github.com/R-V-Abhishek/Peek/releases/latest) are **unsigned** builds for testing:

1. Download `peek-<version>.zip`.
2. Open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → pick the zip. Temporary add-ons are removed when the browser restarts.

Browsers that allow unsigned add-ons (Firefox Developer Edition, Nightly, ESR) can install it permanently: set `xpinstall.signatures.required` to `false` in `about:config`, then use *Install Add-on From File* in `about:addons`.

Requires Firefox 142 or newer (or a Zen build based on it).

## Usage

Default shortcut: **⌘⇧Y** on macOS, **Alt+Shift+Y** elsewhere. You can change it in `about:addons` → ⚙ → *Manage Extension Shortcuts*.

- **Start:** keyboard shortcut, toolbar button, or right-click → *Search with Peek*.
- **Right-click an image → *Search image with Peek*** to search that image straight away, with no drawing. This works inside embedded frames too, as long as Firefox lets Peek run there.
- The screen freezes. **Drag** a rectangle, **circle** something to select the box around it, or **click an image** to
  take all of it.
- Release to search. Results open in a tab next to the current one.
- Hold **⌥ / Alt** while releasing to copy the selection as a PNG.
- **Esc**, right-click or the **✕** button cancels.
- With *On release → Adjust, then Search / Copy* in settings, the box stays editable: drag its edges or corners to resize, drag inside to move, then press *Search*, *Copy* or *Save* (downloads the selection as a PNG).

### Firefox for Android

Open the browser menu → *Extensions* → *Peek — search a region* (Android has no keyboard shortcuts or context menus). Drag or circle with a finger, or tap an image, adjust the box, then tap *Search*, *Copy* or *Save*. Adjust-then-search is the default on Android; tap ✕ to cancel.

## Search engines

| Engine | Status |
| --- | --- |
| Google Lens (default) | Verified: upload redirects to Lens results |
| Bing Visual Search | Verified |
| Yandex Images | Experimental: not reachable from the dev network, so unverified |
| TinEye | Experimental: Cloudflare challenges the upload POST |

Pick an engine in the extension's settings, or right-click the toolbar button.

There's no account or API key. The image goes to the engine's public upload endpoint as a normal form submission in a new tab, so your existing browser session (for example, your Google login) applies. Peek sends the referrer as `no-referrer`, because Lens rejects `moz-extension://` referrers with a 403.

## Privacy

Peek has no analytics, history, or remote code. It stores only your settings (`storage.sync`). An image leaves the browser only when you search, and goes only to the engine you chose.

## Restricted pages

Firefox doesn't let extensions run on `about:` pages, addons.mozilla.org, the PDF viewer, or reader view. On those pages, Peek opens the screenshot in its own tab so you can still select. If Firefox blocks the capture itself, Peek shows a notification instead.

## Development

```sh
pnpm install
pnpm dev     # web-ext run in Zen (/Applications/Zen.app)
pnpm lint    # web-ext lint (AMO checks)
pnpm test    # selection geometry tests (node --test)
pnpm build   # zip into web-ext-artifacts/
```

### Releasing

Bump `version` in `manifest.json` (and `package.json`), commit, then tag and push:

```sh
git tag v0.1.0 && git push origin v0.1.0
```

The Release workflow checks that the tag matches the manifest version, lints, tests, builds, and attaches the zip to a GitHub release.

If the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` are set (from [AMO API keys](https://addons.mozilla.org/developers/addon/api/key/)), it also submits the version to addons.mozilla.org for review. `amo-metadata.json` holds only the per-version license: `web-ext sign` sends it with every version, so listing details (summary, categories) are edited on AMO, not here. To submit by hand:

```sh
WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... pnpm sign
```

To load the extension by hand, open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → `manifest.json`.

Layout:
- `src/background.js`: triggers, capture, injection with restricted-page fallback, context menus
- `src/overlay/overlay.js`: the frozen-screen selection UI (closed Shadow DOM), crop, copy
- `src/upload/`: hands the image to the engine with a top-level form POST
- `src/engines.js`: engine table (single source of truth)
- `src/opener.js`: where results open. Split view can replace this once Firefox/Zen expose an API for it.

## License

[MIT](LICENSE)
