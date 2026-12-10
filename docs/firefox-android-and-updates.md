# Firefox for Android testing and seamless updates

Maintainer notes for Peek. Compatibility facts come from MDN's
[browser-compat-data](https://github.com/mdn/browser-compat-data) (checked 2026-11-28) and the
Extension Workshop guide [Developing extensions for Firefox for Android](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/).

## 1. Android status: supported since 0.1.3

Tested on Firefox for Android 161 (Release). What changed to make it work:

| Android difference | How Peek handles it |
| --- | --- |
| No `browser.commands` or `browser.contextMenus` | [background.js](../src/background.js) and [options.js](../src/options/options.js) register them only if present. The toolbar action (menu → Extensions → Peek) is the only trigger, and the settings page hides the Shortcut row. |
| `tabs.create` rejects `openerTabId` | [opener.js](../src/opener.js) sets it only when `runtime.getPlatformInfo().os` isn't `android`. |
| `captureVisibleTab` also captures the area behind the dynamic toolbar, below the viewport (e.g. 1260×2642 for a 546×1070 viewport at DPR 2.31) | In a page the overlay fills the viewport width and anchors the screenshot at the top, so the frozen frame lines up with the page. The fallback tab still fits the whole screenshot. Checked with the toolbar at the top only. |
| No Esc, right-click or Alt | The overlay has a ✕ cancel button and a touch hint without keys. |
| A finger rarely draws the box right first time | *On release* defaults to *Adjust, then Search / Copy* on Android: drag the edges or corners, then tap Search. |

`gecko_android` in [manifest.json](../manifest.json) makes AMO offer Peek on Android.

From the phone, Peek's own work from tapping Search to the upload starting took 142 ms (1158×729 px crop, 220 KB PNG). The
rest of the wait is the upload and Google Lens.

What Android does support (Firefox for Android version in brackets):

| API | Android |
| --- | --- |
| `action` / `action.onClicked` | yes (same as desktop, 109+) |
| `tabs.captureVisibleTab` | yes (54+) |
| `scripting.executeScript` | yes (102+) |
| `storage.session` | yes (115+) |
| `storage.sync` | yes, but local only: it doesn't sync to the Mozilla account |
| `notifications.create` | yes (48+) |
| `runtime.openOptionsPage`, `options_ui` | yes (57+) |
| `commands` (keyboard shortcuts) | **no** |
| `contextMenus` / `menus` | **no** |

The overlay uses pointer events with `touch-action: none`; drag-to-select, tap-an-image and resizing work with a finger (checked on a device).

## 2. Testing on Firefox for Android

### One-time setup

1. On the Mac, install adb: `brew install --cask android-platform-tools`, then check `adb version`.
2. On the phone:
   - Install Firefox for Android: Nightly (`org.mozilla.fenix`), Beta (`org.mozilla.firefox_beta`) or Release (`org.mozilla.firefox`). Nightly is the easiest for development.
   - Enable **Developer options** (Settings → About phone → tap *Build number* 7 times), then turn on **USB debugging**.
   - In Firefox: Settings → **Remote debugging via USB** → on.
3. Connect the phone by USB and accept the "Allow USB debugging" prompt.
4. `adb devices` should list the device as `device`, not `unauthorized`.

### Run Peek on the phone

```sh
pnpm lint
pnpm exec web-ext run -t firefox-android                       # prompts for the device and the APK
pnpm exec web-ext run -t firefox-android \
  --adb-device <id-from-adb-devices> --firefox-apk org.mozilla.fenix
```

web-ext pushes the extension, starts Firefox with it loaded temporarily, and reloads it when you save a file. Leave
the command running; Ctrl+C removes the extension.

### Debug

- On the desktop, open `about:debugging` in Zen or Firefox → *Setup* → enable USB devices → choose the phone → *Inspect*
  on the Peek entry for the background console. Keep at least one tab open on the phone.
- Logs: `adb logcat | grep -i peek`.

### Test checklist (Android)

- [ ] Peek appears in the browser menu → Extensions, and tapping it starts the overlay (this is how `action` shows up on Android).
- [ ] Drag with a finger selects a region, and the page doesn't scroll while frozen.
- [ ] Circling something with a finger selects the box around the circle; a straight drag still selects corner to
  corner.
- [ ] Tapping an image selects the whole image.
- [ ] Search opens Lens results in a new tab, and the upload isn't rejected.
- [ ] *Copy* button copies the PNG (clipboard permissions vary on mobile).
- [ ] The ✕ button cancels the overlay.
- [ ] Dragging the box's edges, corners and inside resizes and moves it before Search.
- [ ] Restricted pages (`about:`, AMO, PDF viewer) fall back to the capture tab.
- [ ] Settings page opens (Extensions → Peek → Settings) and the engine change persists.
- [ ] Rotating the phone or zooming the page while frozen doesn't misalign the crop.

### Installing permanently on a phone

- From 0.1.3 (`gecko_android` set): install from addons.mozilla.org in Firefox for Android like any add-on.
- **Before that:** Extension Workshop describes a hidden "Install add-on from file" option (Settings → About Firefox → tap the
  logo 5 times). It needs a **signed** `.xpi`, so get one first, e.g. with `web-ext sign --channel=unlisted`. I haven't
  checked which Firefox editions show this option.

## 3. Updating Peek without friction

### How updates reach users (listed on AMO)

- Firefox installs new AMO versions automatically. By default it checks every 24 hours. Users can force a check with
  `about:addons` → ⚙ → *Check for Updates*.
- Users don't need to do anything **unless the update adds permissions**. Firefox then asks the user and holds the update
  until they accept. To keep updates silent:
  - don't add new entries to `permissions` / `host_permissions` without good reason;
  - put new optional capabilities in `optional_permissions` and request them at runtime.
- Settings in `storage.sync` / `storage.local` carry over between updates. If the stored shape changes, migrate it in
  `runtime.onInstalled` (`reason === "update"`).
- Never change the add-on ID `peek@circle-to-search`: a new ID counts as a separate add-on with no update path.
- Every upload needs a **higher** `version` than the last. AMO rejects a version number it has seen before, even
  for a deleted upload.

### Release steps

1. Bump `version` in `manifest.json` **and** `package.json`.
2. `pnpm lint && pnpm build`, and test in a browser (`pnpm dev` runs Zen with auto-reload).
3. Commit, then `git tag vX.Y.Z && git push origin main vX.Y.Z`.
4. The *Release* workflow checks the tag against the manifest, lints, builds, and attaches `peek-X.Y.Z.zip` to a GitHub release.
5. Send it to AMO, either:
   - **By hand:** Developer Hub → Peek → *Upload New Version* → upload the zip from the GitHub release. No source code is
     needed, because there's no build step.
   - **Automatically:** set the two repo secrets below once, and the Release workflow runs `pnpm sign`
     (`web-ext sign --channel=listed`) on every tag. `web-ext sign` sends `amo-metadata.json` with every version and
     overwrites the listing fields it contains, so the file holds only the license; edit the listing on AMO.
6. After AMO review passes, users get the update within about a day.

### Turning on automatic AMO submission

1. Create API credentials at <https://addons.mozilla.org/developers/addon/api/key/>. You get a *JWT issuer* and a *JWT secret*.
2. Store them as GitHub secrets. `gh` prompts for each value, so it never ends up in shell history:

   ```sh
   gh auth switch -u R-V-Abhishek
   gh secret set AMO_JWT_ISSUER -R R-V-Abhishek/Peek
   gh secret set AMO_JWT_SECRET -R R-V-Abhishek/Peek
   ```

3. Push the next tag. The "Submit to addons.mozilla.org" step runs and no longer shows as skipped.

To submit from your machine instead: `WEB_EXT_API_KEY=… WEB_EXT_API_SECRET=… pnpm sign`.

### Local development reloads

- `pnpm dev` (desktop) and `web-ext run -t firefox-android` (phone) reload Peek when you save a file.
- A temporary add-on loaded via `about:debugging` → *Reload* picks up changes without reinstalling.
