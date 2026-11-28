# Peek

**Circle to Search for Zen and Firefox.** Press a shortcut, drag a box around anything on the page (a product, a plant, a meme, text in an image) and Peek searches it with Google Lens, Bing, Yandex or TinEye. No account, no API key, no tracking.

[![CI](https://github.com/R-V-Abhishek/Peek/actions/workflows/ci.yml/badge.svg)](https://github.com/R-V-Abhishek/Peek/actions/workflows/ci.yml)

## Install

Peek isn't on addons.mozilla.org yet, so the release builds are **unsigned**.

1. Download `peek-<version>.zip` from the [latest release](https://github.com/R-V-Abhishek/Peek/releases/latest).
2. Open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → pick the zip. Temporary add-ons are removed when the browser restarts.

Browsers that allow unsigned add-ons (Firefox Developer Edition, Nightly, ESR) can install it permanently: set `xpinstall.signatures.required` to `false` in `about:config`, then use *Install Add-on From File* in `about:addons`.

Requires Firefox 142 or newer (or a Zen build based on it).

## Usage

Default shortcut: **⌘⇧Y** on macOS, **Alt+Shift+Y** elsewhere. You can change it in `about:addons` → ⚙ → *Manage Extension Shortcuts*.

- **Start:** keyboard shortcut, toolbar button, or right-click → *Search with Peek*.
- The screen freezes. **Drag** a rectangle, or **click an image** to take all of it.
- Release to search. Results open in a tab next to the current one.
- Hold **⌥ / Alt** while releasing to copy the selection as a PNG.
- **Esc** or right-click cancels.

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
pnpm build   # zip into web-ext-artifacts/
```

### Releasing

Bump `version` in `manifest.json` (and `package.json`), commit, then tag and push:

```sh
git tag v0.1.0 && git push origin v0.1.0
```

The Release workflow checks that the tag matches the manifest version, lints, builds, and attaches the zip to a GitHub release.

If the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` are set (from [AMO API keys](https://addons.mozilla.org/developers/addon/api/key/)), it also submits the version to addons.mozilla.org for review. Listing metadata lives in `amo-metadata.json`. To submit by hand:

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
