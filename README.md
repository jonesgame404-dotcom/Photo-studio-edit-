# PHOTO ART STUDIO 1.7.0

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
| **Live & selection** | **Live Paint Bucket (K)** — Illustrator-style Live Paint groups on real vector geometry (see `live-paint.js`), **Live Paint Selection (Shift+L)** (select faces / edges of a Live Paint group), **Shape Builder** (Shift+M — Illustrator-style, real vector geometry: hover regions, click / drag to merge, Alt / Option to subtract, Divide mode; see `shape-builder.js`) |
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

Shortcuts are **on in every build, including the Android app** (Settings › Shortcuts turns them off). On Android they are driven by the on-screen **Laptop keyboard** (⌨ button bottom-left, or Window › Laptop Keyboard & Trackpad) or any Bluetooth keyboard; the Laptop keyboard shows the tool for each letter on the key cap, and switches to the Shift+letter set while Shift is armed. Tool and menu accelerator labels are shown everywhere and **Window › Keyboard Shortcuts…** (`Ctrl+Alt+Shift+K`) lets you reassign any tool or command; conflicts are flagged and the map is stored in `localStorage['pas.keys']`.

**Every one of the 108 tools has a shortcut.** Plain letters follow Photoshop/Illustrator (V A O Y Q L C B N G S R M P T I H Z E U W K J…); pressing a family key again cycles its tools (e.g. `M` → rectangle → rounded rectangle → ellipse → line → polygon → star → custom → flare). Shift+letter opens the Illustrator-style set (Shift+E Eraser, Shift+R Warp, Shift+B Blob Brush, Shift+W Width, Shift+M Shape Builder, Shift+L Live Paint Select, Shift+S Symbols, Shift+J Graphs, Shift+O Artboard, Shift+K Slice, Shift+P Perspective, Shift+C Anchor Point, **Shift+N Shaper, Shift+H Rotate View, Shift+U Objects on Path, Shift+D Dimension**, Shift+A Group Selection, Shift+V Vertical Type, Shift+T Touch Type, Shift+G Freeform Gradient, Shift+I Measure, Shift+Q Puppet Warp). Tools that had no key use Alt combinations: Alt+C Scissors, Alt+K Knife, Alt+T Twirl, Alt+P Pucker, Alt+B Bloat, Alt+S Scallop, Alt+Y Crystallize, Alt+W Wrinkle, Alt+M Rounded Rectangle, Alt+A Arc, Alt+I Spiral, Alt+G Rectangular Grid, Alt+= Add Anchor, Alt+- Delete Anchor, Alt+U Curvature, Alt+J Join, Alt+O Reflect, Alt+H Shear, Alt+R Reshape, Alt+Shift+P Print Tiling, Alt+Shift+L Flare, Alt+Shift+G Polar Grid, Alt+Shift+S Smooth, Alt+Shift+E Path Eraser, Alt+Shift+A Area Type, Alt+Shift+T Type on a Path, Alt+Shift+V Vertical Type on a Path, Alt+Shift+W Vertical Area Type, Alt+Shift+D / Q / R Linear / Angular / Radial Dimension. Enter commits (crop, pen, lasso, text), Esc cancels the tool, exits isolation or deselects; the old on-screen ✕ / Enter buttons were removed in favour of the Laptop keyboard.

## Studio modules (vector & production features)

| Module | What it provides |
|---|---|
| `studio.js` | Command registry, dock panels (Appearance, Graphic Styles, Align, Pathfinder, Transform, Layers search, Artboards…), Pathfinder (unite / minus front / intersect / exclude / divide / trim / merge / crop / outline), offset path, simplify, compound paths, clipping & opacity masks, expand appearance, align/distribute, Transform Each, warp/envelope dialog, live effects (roughen, zig-zag, scribble, transform), rulers/guides/grid/smart guides & snapping, isolation mode, multi-select, custom shortcuts (desktop). |
| `studio-io.js` | SVG import with editable Béziers, Image Trace (9 presets, threshold/colours/paths/corners/noise, ignore white), Place (linked/embedded) + Links panel + relink, **Export for Screens & Print** (PNG/JPG/WebP at multiple scales with DPI metadata, SVG, vector PDF with CMYK / bleed / crop marks / TrimBox, EPS, per-artboard batch to ZIP), templates (18 presets), Document Setup (units, bleed, colour mode), Version history with auto-snapshots and restore. |
| `studio-type.js` | Character & Paragraph panels (font browser w/ system fonts + TTF/OTF/WOFF loading, weight 100–900 / variable fonts, tracking, word spacing, leading, baseline shift, stretch, kerning, small caps, strike), justify, multi-column area text, threading overflow, text wrap around objects, Glyphs panel (16 Unicode blocks), change case, fit headline, Create Outlines. Swatches & Colour panel (global colours that update artwork, colour groups, HEX/RGB/HSL/CMYK inputs, Colour Guide harmonies), **Recolor Artwork** dialog. Dimension tools (linear / angular / radial, unit-aware). **Actions** (record commands, filters, adjustments, tool switches → play, apply to all layers, batch files to ZIP, import/export JSON). |
| `studio-3d.js` | 3D Extrude & Bevel, Revolve, Rotate: software renderer with perspective, materials (plastic/matte/glossy/metal/wire), light direction/height, ambient, intensity; output is a group of shaded **editable path layers**; Turntable creates N rotated views + artboards for export. |
| `studio-warp.js` | **Puppet Warp** tool (pin-based similarity-MLS deformation: vector paths stay editable, images are re-meshed with affine triangles, Enter applies / Esc discards), **Touch Type** tool (per-character move / rotate / scale, text stays live and editable), **Print Preview** (paper presets, fit/scale, bleed, crop marks, naive-CMYK ink-coverage / 300 % TAC warning, clearly-labelled approximate soft proof, system print or PDF on Android). |
| `studio-tools2.js` | Toolbar reference alignment: every tool's name and primary function follow the six-category chart (Draw · Select · Navigate · Paint · Text · Modify). New tools: **Shaper** (sketch → crisp rectangle / ellipse / triangle / polygon / line; scribble erases or merges), **Rotate View** (drag to rotate the canvas, double-click resets, View › Reset Rotation), **Objects on Path** (attach selected objects along any path with count, follow-rotation, offset, span, reverse; drag to slide), **Dimension** (one tool: drag = distance, click a circle = radius, Angle mode = vertex + two arms). Shortcuts: Shift+N / Shift+H / Shift+U / Shift+D. |
| `laptop.js` | **Laptop mode** for touch devices (⌨ button bottom-left, or Window › Laptop Keyboard & Trackpad): a floating, draggable panel with a compact keyboard (QWERTY, sticky Shift/Ctrl/Alt, Caps, Fn → F1–F12, arrows, Tab, Enter, Esc, Del, auto-repeat) and a trackpad with L/R buttons and a scroll strip that drives a visible pointer. Tap = click, hold or tap-then-drag = drag, two fingers = scroll/zoom, two-finger tap = right-click. Keys go through the real event path, so every keyboard shortcut works on Android, and typing works in every field and dialog. Replaces the former on-screen ✕ / Enter buttons. |
| `illustrator-ui.js` | **v1.2 Illustrator-style interface**: Illustrator dark palette (#323232 panels, #262626 pasteboard, Spectrum-blue accent, grey active-tool highlight); **Control bar** under the menu (selection label · Fill / Stroke swatches · stroke weight · opacity · X Y W H · align buttons · **workspace switcher** Essentials / Essentials Classic / Painting / Typography / Layout / Tracing / Web · screen mode); **document tab** above the canvas (`Untitled @ 117% (RGB/Preview)`, × closes, + new); **Fill / Stroke indicator** at the bottom of the toolbar with Swap, Default, Colour / Gradient / None (keys `<` `>` `/`, Shift+X swaps on a selection); Illustrator status bar (zoom · ◀ artboard ▶ · tool). Workspaces are also in Window › Workspace. |
| `shape-builder.js` | **v1.3 Shape Builder Tool (Shift+M)** on *real* vector geometry — no rasterising. Select 2+ overlapping vector shapes (or leave fewer selected and every visible shape is used): every shape is converted to exact segments (ellipses / rounded rects → cubic Béziers), all intersections are computed, and a planar graph yields the regions (faces), each tagged with the shapes that contain it. **Hover** highlights the region under the pointer (dashed outlines show all regions); **click or drag** across regions to **Merge** them into one editable path; **Alt / Option** (or Subtract mode) deletes the regions and trims the originals; **Divide** mode splits regions into separate editable objects (or *Divide All Regions*). Curves stay curves — boundary runs are exact de Casteljau sub-curves, so results are ordinary Bézier paths (holes become compound sub-paths, now drawn with the even-odd rule). Handles self-intersecting paths (each lobe is a region), compound paths, rects / ellipses / polygons / stars / custom paths. Properties: Mode (Merge / Subtract / Divide), Gap detection + size (bridges gaps ≤ size between shapes / open ends so nearly-closed areas count as regions), Colour from Artwork / Tool, Fill, Stroke, Stroke width, Selection preview colour, Keep original shapes, Undo / Redo. Originals stay untouched until the pointer is released; each apply is a single History entry. Mouse + keyboard on desktop, touch drag on Android. `window.ShapeBuilder` exposes `build / regionAt / facesToShape / apply / divideAll`. **1.4.1:** clicks on a stroke band or slightly outside a region resolve to the nearest region (tolerance = stroke ÷ 2, min 8 screen px — fixes “No region under the pointer” on thick strokes / touch); enclosed empty areas (holes, areas fenced by crossing paths or lines) are regions like in Illustrator; open paths that carry a fill count as closed. **1.5.1 — region-detection engine fixes (root causes, not the message):** (a) *disjoint groups*: faces vs. outer boundaries are now classified per connected component — previously the single largest cycle in the whole document decided the orientation, so whenever the biggest shape did not touch the others (a background rectangle, a logo next to a big circle…) every face of the other shapes was treated as a hole and they had “no region”; (b) *NaN poisoning*: zero-length flattened pieces (fully-rounded thin rectangles) produced non-finite intersection parameters that corrupted every vertex — pieces are skipped and splits validated; (c) *open filled paths* are closed with a straight chord exactly like the canvas paints them (the closing segment no longer uses the end handles); (d) *sliver faces*: shapes that share a seam (a trimmed piece next to its source, duplicates in place, aligned objects) produced dozens of hair-thin faces — they are merged into their neighbour, so a second Shape Builder operation sees 3 regions instead of 117; (e) negative-size rectangles are normalised in the builder, the renderer and the flattener, and the Rectangle tool no longer mirrors a rectangle dragged up/left to the wrong place. Verified by a 500-arrangement fuzz (random rects / ellipses / stars / polygons / Bézier paths, filled, stroked, open+filled, duplicates): 0 misses with zero tolerance. Tested by `tests/probe-shapebuilder.mjs` (49 checks incl. disjoint groups, nested shapes, NaN case, open-path chord, post-trim seam, duplicates, real-tool reverse drag, hover switching, zoom 50 %/200 % + pan, Alt subtract, Divide, locked/hidden, fuzz; analytic lens / union / crescent areas, divide, keep originals, 3-shape mix, bow-tie, gap, compound holes, hover, real mouse drag, Alt+click, Ctrl+Z, touch). |
| `live-paint.js` | **v1.6 Live Paint Bucket Tool (K) + Live Paint Selection Tool (Shift+L)** — a fully functional Illustrator-style Live Paint on *real* vector geometry. **Groups:** with vector paths selected, the first bucket click (or *Object › Live Paint › Make*, Ctrl+Alt+X, or the *Make Live Paint* button) turns them into a **Live Paint group** (a normal layer group carrying `livePaint` data); clicking a shape with nothing selected groups it together with every path overlapping it; selecting more paths and clicking again *merges* them into the group. **Region detection** re-uses the Shape Builder arrangement engine: exact Béziers, all intersections, compound paths (holes are their own faces), open paths and lines (three crossing lines fence a paintable triangle), stars / polygons / rounded rects / ellipses — faces are the fillable regions, chains of segments between junctions are the paintable edges. **Painting:** hover shows a highlight outline (colour + width + on/off in the options) and a cursor swatch preview (previous / current / next recent colour, ← → cycles); click fills the face under the pointer, drag paints every face crossed (one History entry per gesture); the fill comes from the toolbar **Fill square** by default (HEX / RGB / HSL / CMYK picker, swatches panel, eyedropper) or from the tool (*Colour*, *Gradient* editor, *Pattern* preset, *None* to clear); painting an already painted face replaces its colour. **Edges:** *Paint strokes* (or hold **Shift**) paints edge strokes with the Stroke square / tool colour, width, style (Solid / Dashed / Dotted / Dash-dot) and opacity, *None* removes a stroke. **Alt / Option-click** samples a face's fill or an edge's stroke into the tool. **Gap detection:** Off / Small (3 px) / Medium (6 px) / Large (12 px) / Custom size, stored per group (changing it with a group selected is undoable); *Close Gaps with Paths* turns the detected bridges into real invisible paths. **Editing:** the original paths are never modified or rasterised — move, scale, rotate or reshape them with the Selection / Direct Selection / Pen tools and the group's faces and edges are recalculated while the paint stays on the right regions (paint is keyed by containing paths + normalised position); hiding a member removes its geometry; everything is stored in the document (undo / redo, project save / load). **Release** restores the plain paths with their original appearance; **Expand** converts every painted face and edge into ordinary editable vector paths in a group. The **Live Paint Selection tool** clicks / Shift-clicks / marquees faces and edges; picking a colour in the Fill or Stroke square recolours the selection instantly, *Delete* removes its paint, buttons apply fill / stroke, select *Same Fill*, *All Faces*, *All Edges*. Works with mouse, touch (tap / drag) and stylus at any zoom / pan. Also fixed in this release: layer groups created with Ctrl+G / Pathfinder / SVG import rendered invisible in the composite (missing `visible` / `opacity` fields) and `PAS.setFg / setBg` were not exported (Illustrator-UI swap / default colours threw). **1.6.1 — Live Paint panel:** a floating, draggable **Live Paint** panel (opens with the tool on desktop, *Window › Live Paint Panel (floating)*, dockable with ▢ into the panel dock as *Window › Live Paint*) laid out like the reference: Gap Detection (Off / Small / Medium / Large / Custom) + Gap Tolerance px, *Close Small / Medium / Large Gaps* (bridge gaps up to 3 / 6 / 12 px with real invisible paths, undoable), Fill and Stroke swatches (click → colour picker, dropdown → Swatch / Colour / Gradient / Pattern / None, stroke width), *Highlight Regions*, **Create / Edit / Release / Expand**; groups are named *Live Paint Group*; a “Click to fill this region” / “Click to paint this edge” hint bubble follows the pointer (option *Show hint*). Tested by `tests/probe-livepaint.mjs` (97 checks incl. 25 panel checks — every control, drag, dock, close, hint bubble; original 72: shortcut, options, make, hover highlight + highlight colour, click fill / recolour, undo / redo, drag = one step, Shift edge paint, dashed, opacity, None, eyedropper, gradient / pattern / none / colour fills, move + reshape recalculation, Selection-tool drag, rects / star / Bézier / compound / lines, gap Off / Small / Medium / Large / Custom + undo + Close Gaps, selection tool click / Shift / marquee / Delete / recolour, Expand, Release, zoom 230 % + pan, zoom 50 %, touch tap + drag, hidden member, save / load, degenerate paths, no page errors). |
| `illustrator-tools.js` | **v1.7 Illustrator tool parity (audit of all 87 tools from *“All 80+ Adobe Illustrator Tools Explained”*)** — every tool in the video exists, has the Illustrator shortcut and behaves the Illustrator way; the tools that were only partly working were fixed. **Selection:** Group Selection (Shift+A) now works like Illustrator — first click selects the object *inside* the group, clicking it again selects the whole group, drag moves. **Pen family:** Add Anchor (+) hits every segment of a path including the closing segment of a closed path (hit test on the real Béziers, not the flattened outline); Anchor Point (Shift+C) drags a handle independently; Curvature tool with Backspace. **Type:** Type tool click adds point text, drag draws an area-text box; Area Type / Vertical Area Type draw their container properly. **Drawing:** Pencil closes when ending near the start; Smooth tool drags along a path and relaxes + reduces anchors (Illustrator-style brush, radius option); **Path Eraser erases the span you drag over** — an open path splits into two, a closed path opens (click nibbles a piece); **Scissors** cuts at an anchor or on a segment, opens closed paths cleanly; Join; Shaper gesture recognition; Blob brush union. **Transform:** Rotate / Reflect / Scale / Shear use the Illustrator **reference-point** model — click to set the pivot, drag to transform about it, Shift snaps 45° / locks proportion / axis (`about()` and `reflectMat()` matrix bugs fixed); Free Transform Enter dialog (Free Transform / Perspective Distort / Free Distort). **Perspective:** Perspective Grid (Shift+P) opens a proper 2-point grid with plane widget, keys **1 / 2 / 3 / 4** switch Left / Right / Floor / No plane (also a *Plane* option), shapes drawn while the grid is open are **projected onto the active plane** (homography order bug fixed), Perspective Selection (Shift+V) slides an object along its plane scaling toward the vanishing point, **Esc** / ✕ closes the grid. **Measure:** results (X / Y / W / H / D / angle) show in an on-canvas read-out and the new **Info** panel; Shift constrains to 45°. **Artboard tool:** Shift+drag creates a new artboard even over an existing one. **Zoom:** click zooms in, Alt-click out, scrubby zoom; Hand / Space / Rotate View 15° snap. **Enter opens the Tool Options dialog of the active tool** (all tools, after the tool's own Enter action such as pen / polygon-lasso commit). All legacy handlers were given the full pointer interface (fixes `h.move is not a function` with Add / Delete Anchor, Join, Scissors, Type on a Path). Tested by `tests/probe-video.mjs` (**117 checks** over 18 sections: tool presence + shortcuts for all 87 tools, group selection, anchors, type, line / arc / spiral / grids with arrow keys, shapes with ↑↓, brushes, path editing, reference-point transforms, liquify on vectors, Free Transform, Shape Builder / Live Paint, perspective grid + selection, mesh / gradient / eyedropper / measure / blend, symbols / graphs / artboards / slices, hand / rotate view / zoom, Enter options, undo and zero page errors). |
| `selection-tool.js` | **v1.4 Selection Tool (V)** — the Illustrator selection experience. **Objects:** click to select (exact fill / stroke / pixel hit first, bounds second), Shift-click adds / removes, drag on empty canvas for a **marquee** (touch rule, Shift adds), Select All / Deselect, clicking a grouped object selects the **whole group** (Ctrl/⌘-click or double-click selects inside it), works on images, text, shapes, vector paths, groups and from the Layers panel; locked / hidden objects and the Background are never picked. **Transform controls:** bounding box with **8 scale handles** + a **rotation handle** (and Illustrator's rotate zones just outside the corners); drag to move (3-px threshold prevents accidental moves, Shift constrains to an axis), corner / side handles scale (Shift = proportional, Alt = from centre, Lock proportions option), rotate (Shift = 15° steps), Flip H / V, Rotate 90°, **Alt-drag duplicates**, multiple objects transform together, arrow-key nudges (Shift ×10, configurable step). Objects keep their nature: rects / ellipses stay primitives when moved, paths stay Bézier paths, text stays editable text (rot / scale stored on the text object), images move by offset and are re-sampled once per gesture only. **Properties panel:** X Y W H, rotation, horizontal / vertical scale, opacity, fill / stroke colour, stroke width, lock proportions, Flip / Rotate / Duplicate, **Align** (left / centre / right / top / middle / bottom, distribute H / V, align to Selection or Canvas), **Select** (All, None, Invert, Similar, Same Fill Colour, Same Stroke Colour, Same Appearance, Same Shape Type), Group / Ungroup / Lock / Unlock All / Hide / Show All / Delete, snapping + Smart Guides toggles. **Canvas:** selection outlines (anchor points on a single path), hover highlight, resize / rotate cursors, snapping of edges & centres to objects, canvas and grid with magenta Smart Guides, live measurement label (position / size / angle). **Input:** mouse, stylus, touch — on Android a **two-finger gesture on the selection moves, pinch-scales and rotates it** (elsewhere it still zooms the view). **History:** one entry per gesture / field edit; undo and redo fully restore the objects. New commands: `sel.similar`, `sel.sameFillColor`, `sel.sameStrokeColor`, `sel.sameAppearance`, `sel.sameShapeType`, `sel.invert`, `sel.inside`, `sel.group`, `obj.flipH`, `obj.flipV`, `obj.rotate90`, `obj.unlockSel` (Select / Object menus). `window.SelectionTool` exposes `hitAt / bbox / transformSelection / moveSelection / duplicateSelection / align`. Tested by `tests/probe-selection.mjs` (62 checks: images, text, rectangles & circles, complex paths, groups, multi-selection, locked objects, layers panel, handles, rotation, panel fields, align / distribute, select-same, undo / redo, touch tap / drag / pinch). |
| `studio-pro.js` | **v1.5 Complete Illustrator-style editing system pass.** *Every tool has a settings panel* (new panels for Direct / Object / Group Selection, Polygonal Lasso, Crop with aspect presets, Scissors, Knife, Hand; **Edit › Tool Health Check…** audits all 109 tools for handler + icon + shortcut + settings). **Brush Studio** gains Spacing, Size / Opacity / Angle jitter, pen *Pressure → Size / Opacity* toggles, a live **Stroke Preview**, and four new brush engines (**Scatter, Bristle, Art** — tapered, direction-following — and **Pattern**); the Brush Library saves all of them. **Free Distort Tool** (Alt+Shift+F): drag the four corners of a selection — vector art receives an exact projective (perspective) transform, text / images the closest affine fit; Shift mirrors the opposite corner; one undo step. **Colour**: the picker now shows **CMYK** next to HEX / RGB / HSL (two-way); **Window › Colour Guide** panel (Complementary, Analogous, Triadic, Split-Complementary, Tetradic, Monochromatic, Shades, Pentagram harmonies from the foreground colour with tint/shade ramps, click → foreground, Shift → background, Alt → fill selection, *Save as swatch group*, *Recolor Artwork…*); **gradient dithering** (per-gradient *Dither* checkbox in the gradient editor + global **View › Gradient Dithering**) removes banding on smooth ramps. **Type › Identify Font…** matches the pixels in a selection (or the look of a text layer) against every available font family using shape signatures, and applies the pick to the Type tool / selected text. Direct Selection buttons: make all anchors smooth / corner, open ↔ close path, reverse direction, simplify. Pathfinder: Unite, Minus Front, Minus Back, Intersect, Exclude, Divide, Trim, Merge, Crop, Outline all registered (`pf.*`). Tested by `tests/probe-pro.mjs` (50 checks). |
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
    ├── shape-builder.js / live-paint.js   planar-arrangement engine + Shape Builder / Live Paint tools
    └── main.js       boot, file I/O, keyboard, autosave, IndexedDB projects
```

---

## Tests

Automated Playwright suites (**167 assertions, all green** + studio probes `tests/probe-studio.mjs`, `tests/probe-studio2.mjs`, `tests/probe-shapebuilder.mjs`, `tests/probe-selection.mjs`, `tests/probe-pro.mjs`):

```bash
node tests/test.mjs         # core: tools, layers, history, export, dialogs (56)
node tests/mobile.mjs       # Android viewport, pinch/pan, touch drawing (18)
node tests/integration.mjs  # import, clone/heal, projects, crash recovery (27)
node tests/tools.mjs        # every-tool battery: 99 defs activate, 66 deep behaviours (66)
node tests/probe-pro.mjs    # v1.5: settings coverage, brush studio, CMYK, colour guide, free distort, identify font, dithering (50)
node tests/probe-video.mjs  # v1.7: 87-tool Illustrator audit — behaviours, shortcuts, modifiers, Enter options (117)
node tests/probe-livepaint.mjs # v1.6: Live Paint Bucket / Selection + Live Paint panel — make, highlight, fill, edges, gaps, transforms, expand/release, touch, zoom (97)
```

Totals: **167 core assertions + 117 Illustrator-audit + 97 Live Paint + 49 Shape Builder + 62 Selection + 50 Pro probe checks, all green.**
