# BITZ PRINT RESIZED

Exact-size photo print layout studio — **installable on your phone (Android & iPhone) and works 100% offline**!

## Features

- **Installable & Offline (PWA)**: Add to your phone's home screen and use it anywhere with **no internet required**. All fonts, icons, and PDF/JPG/PNG/DOCX export libraries are bundled inside the app.
- **Exact Physical Print Sizes**: Lay out multiple pictures onto **A4, Legal, Long Bond / Folio (8.5×13 in), Letter (Short Bond), A3, A5, A6, Tabloid, 3R, 4R, 5R, 6R, 8R, S8R**, or **Custom Size**.
- **Type-Mode Resizing Only (No Pinch Resize)**: Resize every photo strictly by typing exact numbers in **`in`**, **`mm`**, **`cm`**, **`px`**, or **`pt`** — pinch-to-zoom resizing is disabled to guarantee accuracy.
- **Auto Alignment & Auto Copy**: Set the number of copies per photo with `-` / `+` buttons or typed quantity, or tap **Fill Page** to auto-calculate the maximum grid per page. Includes Left/Center/Right/Spread horizontal alignment, Top/Center/Bottom vertical alignment, custom margins, gaps, and automatic multi-page overflow!
- **Upload Multiple Photos Anytime**: Keep tapping **Add More Photos** even after uploading — reorder, duplicate, rotate 90°, or edit each photo independently.
- **No Unwanted Cutting — Fit or Cut Option**:
  - **Fit (No Cut)** (default) — keeps 100% of your photo visible with zero cropping.
  - **Cut / Fill** — fills the exact target box cleanly with a 9-point crop focus picker (`X%` / `Y%`).
  - **Stretch** — fills exact width × height without cropping.
  - **Oversize Protection** — warns if a photo is larger than the printable area with one-click **Fit inside page** and orientation switch fixes!
- **Quick Photo Presets**: `1×1"`, `2×2" (PH ID)`, `Passport PH (35×45 mm)`, `Wallet / 2R`, `Instax Mini`, `Calling Card`, `3R`, `4R`, `5R`, `8R`, `5×5 cm`, `7×7 cm`.
- **Aesthetic UI & Themes**: **Dark & Light Mode** plus **7 curated workspace backgrounds** (`Linen`, `Clean`, `Mist Teal`, `Cloud`, `Sand`, `Matcha`, `Dusk`) and a **Custom Color Picker**.
- **Print Guides**: Optional cut borders, corner crop marks, preview-only margin outline, and custom paper background color.
- **Multi-Format Export (Ready to Print @ 150 / 300 / 600 DPI)**:
  - **PDF Document (`.pdf`)** — exact physical page size, multi-page
  - **JPG Image (`.jpg`)** — auto-packed into ZIP if multiple pages
  - **PNG Image (`.png`)** — lossless, with optional transparent background
  - **WebP Image (`.webp`)** — compact modern format
  - **Word Document (`.docx`)** — exact page size for Microsoft Word, WPS Office & Google Docs
  - **ZIP Bundle (`.zip`)** — all pages bundled in one download
  - **Direct Print** — 1:1 Actual Size browser printing
- **Private Offline Storage**: Photos and preferences stay privately on your device (IndexedDB + localStorage). Nothing is uploaded to any server.

## Paano i-install sa CP (Install on Phone)

### Android (Chrome / Edge / Brave)
1. Open the deployed GitHub Pages URL in **Chrome**.
2. Tap **⋮ Menu** → **Install app** (or **Add to Home screen**).
3. Tap the **BITZ Print** icon — it now works offline!

### iPhone / iPad (Safari)
1. Open the deployed GitHub Pages URL in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.

## Local Development / Build

```bash
npm install
npm run dev      # Local dev server
npm run build    # Production offline PWA build in dist/
npm run preview  # Preview production build
```

> **Tip when printing:** Always choose **Scale: 100% / Actual Size** (not "Fit to Page") in your printer settings so every millimeter matches accurately!
