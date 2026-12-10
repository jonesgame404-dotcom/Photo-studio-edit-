# PHOTO ART STUDIO

A complete, professional **Photoshop-style photo editing & logo design studio** that runs
entirely in the browser — fully Android-friendly (touch, pinch-zoom, responsive layout)
and equally at home on tablets and desktop. Every image operation runs locally; **your
photos never leave your device**.

![PHOTO ART STUDIO](../shots/02-desktop.png)

---

## Run it

```bash
cd photo-art-studio
python3 -m http.server 8765
# open http://localhost:8765
```

> Serve over HTTP (not `file://`) so IndexedDB project saving / autosave work.

---

## Android APK

A native installable APK wraps the editor in a hardware-accelerated WebView served
from a synthetic `https://appassets.local` origin (so localStorage / IndexedDB
behave exactly like the web build):

```bash
# build (requires JDK + Android SDK; see android-build/build.sh)
/home/user/android-build/build.sh
# → android-build/PhotoArtStudio.apk  (signed, zipaligned, ~100 KB)
```

**What the Android layer adds**
- `MainActivity` intercepts every request and streams files straight from APK assets
- **Import Photo** opens the system file picker (`onShowFileChooser`)
- **Export / Save project** writes into the device **Downloads** folder via
  `AndroidBridge.saveFile()` (MediaStore on Android 10+, permission flow below that)
- Dark status/navigation bars, keep-screen-on while editing, rotation handled
  without reloading the app, WebView zoom disabled (the app owns pinch-zoom)

Install: copy the APK to an Android device → open → allow “install from unknown
sources” when prompted. minSdk 24 (Android 7.0) · targetSdk 34 · signed with a
release keystore (`android-build/photoartstudio.keystore`, password `android`).

---

## What's inside

### 1 · Editing workspace
- Large central canvas · vertical tool rail on the left · properties + layers panels on the right
- Top bar: **Undo · Redo · Import · Save · Export · Settings** + zoom / rotate-view controls
- Zoom in/out, fit-to-screen, 100 %, rotate view, **pinch-to-zoom & two-finger pan**
- Dark professional UI, responsive from 360 px phones to desktop, tooltips on every control
- Keyboard **Space** = temporary hand tool, `[` / `]` = brush size

### 2 · Complete tool set — 99 tools (all functional, none placeholders)
Left rail is a **two-column grouped toolbar** (Illustrator-style): each group shows its
primary tool(s) plus a corner button — **click or hold** opens the full flyout with
shortcuts + live Properties. `Customize…` dialog reorders/hides groups.

| Group | Tools |
|---|---|
| **Selection** | Move, Direct Selection (anchor editing), Object Selection, **Group Selection** (whole-group click + drag), Magic Wand, Lasso, Polygonal Lasso, Quick Selection, Rectangular & Elliptical Marquee, Crop (handles, aspect presets, rotate) |
| **Drawing** | Brush, Pencil, Blob Brush, Eraser, Paint Bucket (contiguous/non-contiguous), Gradient (linear/radial) + **Freeform Gradient** with on-canvas stops, Clone Stamp, Healing Brush, Blur, Sharpen, Smudge — each with size, hardness, opacity, flow |
| **Shapes & design** | Rectangle (corner radius), Ellipse, Line, Polygon, Star, Custom Shapes, **Rounded Rect, Arc, Spiral, Grid, Polar Grid, Flare** generators — all live preview + commit as **editable vector layers** |
| **Pen & paths** | Pen with bezier handles, Add/Delete Anchor, Convert Anchor, Curvature, Freehand, Curved lines, **Path Eraser, Join Paths** |
| **Type** | Point/area/vertical/vertical-area text, **Type on a Path**, **Vertical Type on a Path**, text→**outlines** |
| **Live & selection** | **Live Paint** (click enclosed regions to fill, seed-seek flood), **Live Selection** (region → selection), **Shape Builder** (click strokes to union shapes, click fill regions to subtract) |
| **Transform** | Free Transform, Rotate, Reflect, Shear, Scale, Width, **Reshape** (bend a segment), **Smooth** (round anchors), Perspective Grid + Perspective Selection |
| **Liquify** | **Warp, Twirl, Pucker, Bloat, Scallop, Crystallize, Wrinkle** — real pixel-distortion brushes on the active pixel layer |
| **Symbols** | Symbol Sprayer/Shifter/Sizer/Rotator/Stainer/Screener/Styler + Create Symbol |
| **Graphs** | Column, Bar, Stacked Column, **Stacked Bar**, Line, Area, Scatter, Pie, Radar — editable with data dialog |
| **Mesh** | Gradient Mesh (click to place a mesh, per-node colour handles) |
| **Artboards & slices** | Artboard, Artboard Select, Slice, Slice Select, **Scissors** (cut a path in two), **Knife** (slice straight through shapes), **Print Tiling** (draggable page-tile grid), Measure |
| **Text** | Add/edit text, font, size, bold/italic, alignment, colour, outline, drop shadow, **curved text** |
| **Colour** | FG/BG swatches (X/D), HSV colour picker with recent swatches, Eyedropper, Brightness/Contrast, Exposure, Hue/Saturation/Lightness, Colour Temperature, Colour Balance (with live preview) |

**Keymap:** V/A direct·move · Q/L selection · B brush family · G gradient family ·
S stamp family · R raster effects · E transform family · P path family · T type family ·
K live-paint · J graphs · I measure · U mesh · single-letter Y/N/O/C/H/Z/W ·
`Shift+letter` secondary tools (Shift+R warp · Shift+L live-paint select · Shift+C convert
anchor · Shift+E eraser · Shift+M shape builder · Shift+S symbols · Shift+K slice ·
Shift+J graphs) · **F full screen · `/` fit · `<`/`>` zoom · X/D colours**.

### 3 · Professional features
- Layers: add, duplicate, delete, rename, hide, lock, reorder (drag), **groups**, opacity, **16 blend modes**
- **Layer masks**, **clipping masks**, **layer effects** (drop shadow, outer glow, stroke)
- Filters: blur, sharpen, grayscale, sepia, invert, vignette, noise, pixelate, **solid-background removal**
- Auto-enhance, image resize, rotate 90°, flip H/V, flatten, merge down
- Selection-aware editing everywhere (feather, add/subtract/intersect, invert, clear)

### 4 · Logo Design Studio
- Draw vector outlines over photos with the Pen tool; edit anchors with Direct Selection
- Combine shapes + text on transparent canvases, export **transparent PNG**
- Save editable `.pasjson` project files or store projects in the browser and reopen them later

### 5 · Import / Export
- Import via file picker, **drag & drop**, or **clipboard paste** — PNG, JPG, JPEG, WebP
- Export PNG / JPG / WebP with quality slider, scale presets and live preview
- **Autosave** to IndexedDB + **crash-recovery prompt** on next launch

### 6 · History
- Full undo/redo stack (memory-budgeted), clear selection, reset tool settings

---

## Keyboard shortcuts

**Android app: there are no keyboard shortcuts.** The APK injects `window.PAS_ANDROID=true`, which sets `Settings.shortcuts=false`: the key map is empty, no key events are handled, tool/menu accelerator labels are hidden and the Shortcuts dialog is disabled. Every action is reachable from the toolbar, menus and panels.

**Desktop/web build:** shortcuts are on by default and fully customizable (Window › Keyboard Shortcuts… or `Ctrl+Alt+Shift+K`). Assignments are per tool/command, conflicts are flagged, and the map is stored in `localStorage['pas.keys']`. Turn them off entirely with Settings › Shortcuts.

| Key | Action | Key | Action |
|---|---|---|---|
| `V A O W L Q M C` | selection tools | `B E G S R` | brush / eraser / bucket / clone / blur families |
| `U` (press again) | cycle shape tools | `P` (press again) | pen → freehand → curve |
| `T I H Z` | text / eyedropper / hand / zoom | `Space` | pan |
| `Ctrl+Z / Ctrl+Y` | undo / redo | `Ctrl+S / Ctrl+Shift+E` | save / export |
| `Ctrl+A / Ctrl+D` | select all / deselect | `0 / 1 / + / −` | fit / 100 % / zoom |
| `X / D` | swap / default colours | `Enter / Esc` | commit / cancel (crop, pen, lasso) |

---

## Studio modules (vector & production features)

| Module | What it provides |
|---|---|
| `studio.js` | Command registry, dock panels (Appearance, Graphic Styles, Align, Pathfinder, Transform, Layers search, Artboards…), Pathfinder (unite / minus front / intersect / exclude / divide / trim / merge / crop / outline), offset path, simplify, compound paths, clipping & opacity masks, expand appearance, align/distribute, Transform Each, warp/envelope dialog, live effects (roughen, zig-zag, scribble, transform), rulers/guides/grid/smart guides & snapping, isolation mode, multi-select, custom shortcuts (desktop). |
| `studio-io.js` | SVG import with editable Béziers, Image Trace (9 presets, threshold/colours/paths/corners/noise, ignore white), Place (linked/embedded) + Links panel + relink, **Export for Screens & Print** (PNG/JPG/WebP at multiple scales with DPI metadata, SVG, vector PDF with CMYK / bleed / crop marks / TrimBox, EPS, per-artboard batch to ZIP), templates (18 presets), Document Setup (units, bleed, colour mode), Version history with auto-snapshots and restore. |
| `studio-type.js` | Character & Paragraph panels (font browser w/ system fonts + TTF/OTF/WOFF loading, weight 100–900 / variable fonts, tracking, word spacing, leading, baseline shift, stretch, kerning, small caps, strike), justify, multi-column area text, threading overflow, text wrap around objects, Glyphs panel (16 Unicode blocks), change case, fit headline, Create Outlines. Swatches & Colour panel (global colours that update artwork, colour groups, HEX/RGB/HSL/CMYK inputs, Colour Guide harmonies), **Recolor Artwork** dialog. Dimension tools (linear / angular / radial, unit-aware). **Actions** (record commands, filters, adjustments, tool switches → play, apply to all layers, batch files to ZIP, import/export JSON). |
| `studio-3d.js` | 3D Extrude & Bevel, Revolve, Rotate: software renderer with perspective, materials (plastic/matte/glossy/metal/wire), light direction/height, ambient, intensity; output is a group of shaded **editable path layers**; Turntable creates N rotated views + artboards for export. |
| `studio-warp.js` | **Puppet Warp** tool (pin-based similarity-MLS deformation: vector paths stay editable, images are re-meshed with affine triangles, Enter applies / Esc discards), **Touch Type** tool (per-character move / rotate / scale, text stays live and editable), **Print Preview** (paper presets, fit/scale, bleed, crop marks, naive-CMYK ink-coverage / 300 % TAC warning, clearly-labelled approximate soft proof, system print or PDF on Android). |
| `studio-tools2.js` | Toolbar reference alignment: every tool's name and primary function follow the six-category chart (Draw · Select · Navigate · Paint · Text · Modify). New tools: **Shaper** (sketch → crisp rectangle / ellipse / triangle / polygon / line; scribble erases or merges), **Rotate View** (drag to rotate the canvas, double-click resets, View › Reset Rotation), **Objects on Path** (attach selected objects along any path with count, follow-rotation, offset, span, reverse; drag to slide), **Dimension** (one tool: drag = distance, click a circle = radius, Angle mode = vertex + two arms). No shortcuts are assigned to any new tool. |
| `laptop.js` | **Laptop mode** for touch devices (⌨ button bottom-left, or Window › Laptop Keyboard & Trackpad): a floating, draggable panel with a compact keyboard (QWERTY, sticky Shift/Ctrl/Alt, Caps, Fn → F1–F12, arrows, Tab, Enter, Esc, Del, auto-repeat) and a trackpad with L/R buttons and a scroll strip that drives a visible pointer. Tap = click, hold or tap-then-drag = drag, two fingers = scroll/zoom, two-finger tap = right-click. Keys go through the real event path, so keyboard shortcuts work on Android even though hardware shortcuts are off, and typing works in every field and dialog. |
| `studio-pattern.js` | Pattern Maker from selection (grid / brick / hex tiles, spacing, scale, rotation, overlap, background), document + personal library, apply as fill, expand to pixels, saved inside project files. |
| `studio-ai.js` | **AI Creative Studio (BETA, bring-your-own key).** Text→Vector (SVG from a text model, imported as editable paths), Concept→Vector (image + trace), Text→Image, Generative Fill (selection-masked inpainting), Generative Expand, Text→Pattern, Rewrite, Retype (image→editable text), Generative Recolor, Design critique. Providers: OpenAI, Anthropic, Google Gemini, Stability, or any OpenAI-compatible endpoint. Shows loading state, provider errors, rate/credit limits and an approximate cost counter; **no result is ever simulated** — without a key or network every feature reports itself unavailable. On-device Remove Background (colour-key flood) and Image Trace work offline. |

Original branding and code throughout; no third-party editor assets. Features are inspired by industry vector editors but no parity is claimed.

---

## Project layout

```
photo-art-studio/
├── index.html        app shell + SVG icon sprite
├── styles.css        dark Photoshop-style theme, responsive breakpoints
└── js/
    ├── engine.js     document/layers/composite/selection/history/adjustments/filters
    ├── tools.js      every tool + pointer & touch pipeline + brush engine
    ├── ui.js         panels, menus, dialogs, colour picker, tooltips, toasts
    ├── studio*.js    vector studio modules (see table above)
    └── main.js       boot, file I/O, keyboard, autosave, IndexedDB projects
```

---

## Tests

Automated Playwright suites (**166 assertions, all green** + studio probes `tests/probe-studio.mjs`, `tests/probe-studio2.mjs`):

```bash
node tests/test.mjs         # core: tools, layers, history, export, dialogs (56)
node tests/mobile.mjs       # Android viewport, pinch/pan, touch drawing (18)
node tests/integration.mjs  # import, clone/heal, projects, crash recovery (27)
node tests/tools.mjs        # every-tool battery: 99 defs activate, 65 deep behaviours (65)
```

Totals: **166 assertions, all green.**
