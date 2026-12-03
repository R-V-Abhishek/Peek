# Optimization opportunities

Where Peek could get faster, and what is known about each. Measure before changing anything: only the search
handoff has been timed so far.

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

### 1. Smaller search upload (likely the most useful)

[overlay.js](../src/overlay/overlay.js) `crop()` always makes a PNG, capped at `MAX_EDGE` = 2048 px on the long side.
A photo-like crop compresses far better as JPEG (or WebP, if the engines accept it).

- Change: encode searches as JPEG (quality around 0.9); keep PNG for *Copy*. Possibly lower `MAX_EDGE` if the engines
  downscale anyway.
- Expected gain: probably a several-fold smaller upload. It matters on slow mobile uplinks; on fast 4G, 220 KB already
  uploads in a fraction of a second.
- Unknowns: Lens and Bing result quality with JPEG, which formats each engine accepts, and how far Lens downscales.
- Measure: crop size for PNG vs JPEG on a few typical selections, and compare the results pages.

Bing's field takes base64 text (`encoding: "base64"` in [engines.js](../src/engines.js)), so its upload is about a third
larger than the image. That is the endpoint's format, not something Peek can drop.

### 2. Time to open the overlay (not measured)

Before the overlay appears, [background.js](../src/background.js) `startPeek()`:

1. captures the whole viewport as PNG (`captureVisibleTab`, 1260×2642 px on the test phone),
2. injects `overlay.js`, then passes the PNG data URL into the page as an argument,
3. decodes it twice in `start()`: once into an `<img>` for display and once into an `ImageBitmap` for cropping, after
   converting base64 to bytes in a JavaScript loop.

Ideas, all unmeasured:

- Capture as JPEG at high quality if PNG encoding dominates (costs some crop quality, including for *Copy*).
- Decode once, e.g. show the `ImageBitmap` on a canvas instead of an `<img>`.
- Inject the overlay script and start it in one `executeScript` call.

Measure first: log `Date.now()` at the action click, after capture, after injection and when the overlay is visible,
the same way the search handoff was timed.

### 3. Image targets on heavy pages (not measured)

`collectTargets()` in [overlay.js](../src/overlay/overlay.js) calls `getBoundingClientRect()` on up to 400
images, videos, canvases and SVGs when the overlay opens. On image-heavy pages this forces layout work at the moment
of freezing. Only worth changing if timing shows it.

## Not worth doing

- **Passing a Blob instead of a data URL** between the overlay, background and upload tab: the whole handoff takes
  30 ms (base64, messaging, storage, reading the image).
- **Speeding up Lens itself:** after the POST, the time is Google's. Bing might load faster on phones; compare before
  suggesting it as the Android default.
