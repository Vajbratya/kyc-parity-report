# kyc-parity-report

Two things live in this repo:

1. **`/` — the generator app.** Pick one of the 20 templates, type the fields, upload a photo,
   draw a signature, choose a plate or upload your own, dial temperature/exposure, pick the
   EXIF body, generate. Output is **2822×3024**, JPEG **q0.95**, baseline **4:2:0**, with a
   full 31/32-tag device EXIF block injected by the Worker.
2. **`/report.html`** — the parity report (blind A/B 43.5 % calibrated vs 55 % gate, all DoD
   metrics with per-pair detail).

## Architecture

* `public/` — static shell, template catalogue, 20 document plates, 15 background plates,
  the ZQK document font.
* `src/worker.ts` — `POST /api/encode` takes the client-rendered JPEG and returns it with an
  APP1 Exif segment spliced in after APP0. `GET /api/devices` exposes the recovered pool.
* `src/exif.ts` — TIFF/IFD writer ported from `generator/exif.py`: same tag order, same
  types, timestamps/sub-seconds/dimensions rewritten per render.

Client-side rendering matches the service's measured behaviour: canvas at native size,
`toBlob('image/jpeg', 0.95)` (libjpeg q95 tables, 4:2:0), custom plates normalised to
height 3000 with a 4000 px centre crop and the exact temperature/exposure formulas
(`exposureFactor = 2^EV`, `tempDelta = (K-5500)/2800`, ±0.2 shift, 0.05 green, saturation
0.85 on custom plates).

```bash
npm i && cf deploy
```

## Known limits

* Text slots exist for **USA Passport(2007)** only (5 slots). The other 19 templates render
  the plate artwork with its demo text and do not yet substitute values — the slot tables
  need one distinctive-value generation per template, blocked by the `IP_BLOCKED` ban.
* Slots patch the demo text with a blurred neighbourhood; the patch edges are visible on
  busy artwork.
* Photo and signature are composited at fixed rectangles per template (measured for USA only).
