# Firefox for Android testing and seamless updates

Maintainer notes for Peek. Compatibility facts come from MDN's
[browser-compat-data](https://github.com/mdn/browser-compat-data) (checked 2026-11-28) and the
Extension Workshop guide [Developing extensions for Firefox for Android](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/).

## 1. Android status: not ready yet

Peek won't work on Firefox for Android as it is now. Fix these before testing on a phone:

| Problem | Where | Effect on Android |
| --- | --- | --- |
| `browser.commands` doesn't exist on Android | [background.js:84](../src/background.js#L84) | The top-level `addListener` throws, so the background script stops there. `action.onClicked` (line 89), menus and storage listeners never register, and Peek does nothing. |
| `browser.contextMenus` doesn't exist on Android | [background.js:94-131](../src/background.js#L94-L131) | It would throw too, even after the line 84 fix. |
| `browser.commands.getAll()` in settings | [options.js:20](../src/options/options.js#L20) | The settings page fails to load. |
| No touch way to cancel | [overlay.js:397-403](../src/overlay/overlay.js#L397-L403) | Cancelling needs Esc or right-click. A phone has neither, so you're stuck on the frozen page. Add a cancel button to the bar. |
| Hint pill mentions keyboard keys | [overlay.js:208](../src/overlay/overlay.js#L208) | It shows "hold Alt" and "Esc", which mean nothing on a phone. |
| No `gecko_android` in the manifest | [manifest.json](../manifest.json) | AMO treats the add-on as desktop-only and doesn't offer it on Android. Add `"gecko_android": {}` under `browser_specific_settings` only after testing on a device. |

The fix: guard the desktop-only APIs (`if (browser.commands)`, `if (browser.contextMenus)`) and keep `action.onClicked`
as the trigger on Android.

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

The overlay uses pointer events with `touch-action: none`, so drag-to-select should work with a finger. Confirm on a device.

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
- [ ] Tapping an image selects the whole image.
- [ ] Search opens Lens results in a new tab, and the upload isn't rejected.
- [ ] *Copy* button copies the PNG (clipboard permissions vary on mobile).
- [ ] The overlay can be cancelled by touch (needs the fix above).
- [ ] Restricted pages (`about:`, AMO, PDF viewer) fall back to the capture tab.
- [ ] Settings page opens (Extensions → Peek → Settings) and the engine change persists.
- [ ] Rotating the phone or zooming the page while frozen doesn't misalign the crop.

### Installing permanently on a phone

- **After AMO approval** with `gecko_android` set: install from addons.mozilla.org in Firefox for Android like any add-on.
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
     (`web-ext sign --channel=listed`, metadata from `amo-metadata.json`) on every tag.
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
