# Glance

Select any part of the page and search it. A circle-to-search style extension for Zen / Firefox.

- **Start:** keyboard shortcut, toolbar button, or right-click → *Search with Glance*.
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

There's no account or API key. The image goes to the engine's public upload endpoint as a normal form submission in a new tab, so your existing browser session (for example, your Google login) applies. Glance sends the referrer as `no-referrer`, because Lens rejects `moz-extension://` referrers with a 403.

## Privacy

Glance has no analytics, history, or remote code. It stores only your settings (`storage.sync`). An image leaves the browser only when you search, and goes only to the engine you chose.

## Restricted pages

Firefox doesn't let extensions run on `about:` pages, addons.mozilla.org, the PDF viewer, or reader view. On those pages, Glance opens the screenshot in its own tab so you can still select. If Firefox blocks the capture itself, Glance shows a notification instead.

## Development

```sh
pnpm install
pnpm dev     # web-ext run in Zen (/Applications/Zen.app)
pnpm lint    # web-ext lint (AMO checks)
pnpm build   # zip into web-ext-artifacts/
```

To load the extension by hand, open `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → `manifest.json`.

Layout:
- `src/background.js`: triggers, capture, injection with restricted-page fallback, context menus
- `src/overlay/overlay.js`: the frozen-screen selection UI (closed Shadow DOM), crop, copy
- `src/upload/`: hands the image to the engine with a top-level form POST
- `src/engines.js`: engine table (single source of truth)
- `src/opener.js`: where results open. Split view can replace this once Firefox/Zen expose an API for it.
