# Optimization opportunities

Where Peek could get faster, and what is known about each. Measure before changing anything (see
[How to measure](#how-to-measure)).

## What has been measured

On Firefox for Android 161 (vivo I2221, 2026-12-03), from tapping *Search* to the form POST leaving the upload tab:

| Step | Time |
| --- | --- |
| Crop and encode PNG (1158×729 px, 220 KB) | 34 ms |
| Blob → base64 data URL | 1 ms |
| Overlay → background message | 11 ms |
| Store in `storage.session`, open the upload tab | 4 ms |
| Upload tab load | 78 ms |
| Upload tab reads the image | 14 ms |
| **Total before upload** | **142 ms** |

The search wait the user notices comes after this: the upload, Google's processing and the Lens results page loading
on the phone. Peek can only affect the upload size.

## Opportunities

### 1. Smaller search upload: done

[overlay.js](../src/overlay/overlay.js) `crop()` now encodes searches as JPEG (quality 0.9) and keeps PNG for *Copy*.
Measured on the same phone (2026-12-10):

| Crop | PNG | JPEG 0.9 |
| --- | --- | --- |
| Photos, 620×560 px | 544 KB, 102 ms to encode | 92 KB, 15 ms |
| Text only, 1200×700 px | 126 KB | 134 KB |
| Text and images, 1200×900 px | 796 KB | 147 KB |
| Full screen | 1201 KB | 474 KB |
| Measured flow, 435×346 px (median of 5–6 runs) | 160 KB, 14 ms | 40 KB, 6 ms |

Tap *Search* → form POST went from 117 ms to 93 ms (median), before counting the smaller upload itself. Lens returned
the same results for the photo crop and the text crop in both formats. WebP was rejected: 166–1124 ms to encode on the
phone. `MAX_EDGE` is unchanged.

Bing's field takes base64 text (`encoding: "base64"` in [engines.js](../src/engines.js)), so its upload is about a third
larger than the image. That is the endpoint's format, not something Peek can drop.

### 2. Time to open the overlay

Measured on the same phone (Firefox for Android 161, 2026-12-09, Wikipedia *Cat* article, median of 4–6 runs, from
the action click to the overlay's first frame):

| Step | Before | After |
| --- | --- | --- |
| `captureVisibleTab` as PNG (1260×2642 px, 1.7 MB data URL) | 159 ms | 144 ms |
| Inject `overlay.js` | 12 ms | 0 ms (runs during the capture) |
| `executeScript` call that passes the screenshot into the page | 59 ms | 57 ms |
| Decode the screenshot | 46 ms | 30 ms |
| Collect image targets and show the overlay | 4 ms | 4 ms |
| **Click → overlay visible** | **285 ms** | **246 ms** |

The capture varies with the page (99 ms on a plain page, 159 ms on the *Cat* article), so it is likely PNG encoding.

Done:

- [background.js](../src/background.js) `startPeek()` injects `overlay.js` and loads settings while the capture runs.
  The script only defines `window.__peek`, so it can't appear in the screenshot. `runtime.getPlatformInfo()` is asked
  once per page instead of on every settings load.
- `start()` in [overlay.js](../src/overlay/overlay.js) decodes the screenshot once into an `ImageBitmap`, draws it on
  a canvas for display, and converts base64 with `Uint8Array.fromBase64` instead of a JavaScript loop.

Still open: capturing as JPEG. Measured in the background on the same page, five captures each:

| Format | Capture | Data URL | Decode |
| --- | --- | --- | --- |
| PNG | 130–135 ms | 1711 KB | 37 ms |
| JPEG, quality 92 | 80–84 ms | 847 KB | 29 ms |
| JPEG, quality 85 | 65–74 ms | 552 KB | 23 ms |

A smaller data URL should also shorten the `executeScript` hop. The cost is JPEG artifacts in every crop, including
*Copy*.

### 3. Image targets on heavy pages: not worth doing

`collectTargets()` in [overlay.js](../src/overlay/overlay.js) took 1–2 ms on every page tried on the phone (one 22 ms
and one 46 ms outlier on the first run after loading). Mobile Wikipedia and Commons pages exposed only 0–6 targets,
so a page with hundreds of images is still untested, but nothing so far justifies moving it off the freeze.

## How to measure

Development installs (`web-ext run`, *Load Temporary Add-on*) record timing marks; AMO builds don't. Each mark is
a `storage.session` key `timing:<ms>:<label>` written by the background, and the desktop background console also logs
`Peek timing <label> <ms>`. On Android, console output doesn't reach `adb logcat` on Release builds: read the keys over
remote debugging instead, for example by evaluating `browser.storage.session.get(null)` in the background through
`about:debugging`.

Marks, in order: `click`, `captured`, `injected`, `overlay-start`, `decoded`, `targets(n)`, `visible`,
`search-tapped`, `encoded(type WxH bytes)`, `search-received`, `tab-opened`, `upload-loaded`, `image-read`, `submit`.

## Not worth doing

- **Passing a Blob instead of a data URL** between the overlay, background and upload tab: the whole handoff takes
  30 ms (base64, messaging, storage, reading the image).
- **Speeding up Lens itself:** after the POST, the time is Google's. Bing might load faster on phones; compare before
  suggesting it as the Android default.
