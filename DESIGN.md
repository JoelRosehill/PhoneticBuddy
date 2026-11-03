---
name: PhoneticBuddy
description: A phone-first NATO voice-procedure trainer drawn as a sheet of a 1:50 000 military map.
colors:
  paper: "#eef0ea"
  sheet: "#f8f9f5"
  ink: "#1c2321"
  ink-2: "#464f4b"
  ink-3: "#5f6864"
  rule: "#cdd2ca"
  rule-soft: "#dfe3dc"
  grid: "#2f6f9f"
  water: "#d4e4ec"
  water-line: "#6e9dbd"
  veg: "#dce8d0"
  veg-line: "#5d8a52"
  land: "#f4f4ee"
  land-line: "#a9ada4"
  contour: "#8a5a2b"
  contour-soft: "rgba(138, 90, 43, 0.12)"
  friend: "#2a6797"
  friend-soft: "rgba(42, 103, 151, 0.1)"
  red: "#c23a2a"
  red-soft: "rgba(194, 58, 42, 0.09)"
  ok: "#357345"
  ok-soft: "rgba(53, 115, 69, 0.1)"
  scrim: "rgba(28, 35, 33, 0.42)"
  paper-night: "#11171a"
  sheet-night: "#182024"
  ink-night: "#e5e9e3"
  ink-2-night: "#b3bcb6"
  ink-3-night: "#8f9a94"
  rule-night: "#2c373b"
  rule-soft-night: "#222c30"
  grid-night: "#6da8d1"
  water-night: "#0d1e29"
  water-line-night: "#3a6c8b"
  veg-night: "#1a2a21"
  veg-line-night: "#4f8058"
  land-night: "#151c1f"
  land-line-night: "#34403f"
  contour-night: "#cfa06a"
  contour-soft-night: "rgba(207, 160, 106, 0.12)"
  friend-night: "#78b2db"
  friend-soft-night: "rgba(120, 178, 219, 0.12)"
  red-night: "#f0705c"
  red-soft-night: "rgba(240, 112, 92, 0.12)"
  ok-night: "#7cc68b"
  ok-soft-night: "rgba(124, 198, 139, 0.12)"
  scrim-night: "rgba(4, 7, 8, 0.66)"
  lcd-glass: "#a8b69e"
  lcd-ink: "#1f2c23"
typography:
  display:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.005em"
  headline:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "25px"
    fontWeight: 700
    lineHeight: 1.12
  title:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.1
  transmission:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.01em"
  label:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    letterSpacing: "0.02em"
  body:
    fontFamily: "ui-sans-serif, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  note:
    fontFamily: "ui-sans-serif, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  figure:
    fontFamily: "ui-monospace, SF Mono, Cascadia Mono, Menlo, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1
rounded:
  frame: "2px"
  annotation: "3px"
  control: "6px"
  modal: "8px"
  circle: "50%"
spacing:
  hair: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  pad: "16px"
  lg: "18px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "14px 18px"
    height: "52px"
  button-primary-hover:
    backgroundColor: "{colors.friend}"
    textColor: "{colors.paper}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
    height: "44px"
  button-outline-hover:
    backgroundColor: "{colors.rule-soft}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.red}"
    rounded: "{rounded.control}"
  segmented-option:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "8px 6px"
    height: "46px"
  segmented-option-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.sheet}"
  input-field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
    height: "46px"
  sheet-frame:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    padding: "12px 14px 14px"
  annotation-box:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.annotation}"
    padding: "5px 10px"
  mode-chip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.note}"
    rounded: "{rounded.annotation}"
    padding: "2px 8px"
  legend-step:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.figure}"
    rounded: "{rounded.frame}"
    size: "22px"
  legend-step-done:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  legend-step-here:
    textColor: "{colors.friend}"
  mission-frame:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.friend}"
    typography: "{typography.figure}"
    rounded: "{rounded.frame}"
    width: "26px"
    height: "20px"
  mission-frame-done:
    backgroundColor: "{colors.friend}"
    textColor: "{colors.sheet}"
  pack-objective:
    backgroundColor: "{colors.ink}"
    rounded: "{rounded.circle}"
    size: "14px"
  handset-lcd:
    backgroundColor: "{colors.lcd-glass}"
    textColor: "{colors.lcd-ink}"
    typography: "{typography.figure}"
    rounded: "{rounded.frame}"
  modal:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.modal}"
    padding: "18px"
---

# Design System: PhoneticBuddy

## Overview

**Creative North Star: "The Map Sheet"**

Every screen is a sheet of a 1:50 000 military map. The top bar is the sheet collar, closed by a heavy 2px neatline; the map itself carries a printed margin ruler of graticule values; the briefing is a neatlined sheet with its coordinates in the margin; the radio screen ends in a legend strip, the way a printed sheet ends in its key. Colour comes only from the map's own inks: black for lettering and frames, contour brown, vegetation green, water and friendly blue, and annotation red. Each hue has a map job and does no decorative work.

Density is that of a field document: one body size, hairline rules between rows, fixed columns, nothing floating on shadows. The page is cool map paper by day and a night-map slate in the dark theme, and both themes are complete palettes rather than an inversion. The single physical object in the world is the rendered handset in the dock. It is the push-to-talk key, it is the only thing allowed to cast a shadow, and it reacts to touch like hardware.

The world rejects two things by construction: the dark terminal with neon green, and the chat-bubble learning app. Transmissions are lettered like map names, not set in speech bubbles; the log is a ruled table, not a conversation.

**Key Characteristics:**
- 2px ink neatline frames the sheets that matter; 1px hairlines separate everything else.
- Condensed map lettering (Barlow Condensed) for names, labels and every transmission; system sans for reading; monospace only for figures and times.
- Hues are map symbology: ink objective, blue mission frames, green land, blue water, brown contour, red for transmit and faults.
- Flat paper; the handset is the only lit, shadowed object.
- Light and dark are both first-class, switched by system preference or a saved manual toggle.

## Colors

A restrained topographic palette: neutral map paper and ink, plus the four colours a printed map already owns, each assigned a single job.

### Primary
- **Map Ink** (light `ink`, night `ink-night`): all lettering, the 2px neatline, frame borders, the pack objective dot, the primary button fill, the selected segment, the done legend step. Ink is the identity; the system has no brand accent beyond it.

### Secondary
- **Friendly Blue** (`friend` / `friend-night`): the NATO friendly-unit colour. Mission frames on the map, the trainee's own lines in the log and the briefing examples, the current legend step, the tutorial model answer, inline text links, focus rings, selection, and the primary button hover. Its tint `friend-soft` backs the model answer and callsign preview.
- **Grid Blue** (`grid` / `grid-night`): graticule lines only, at 35% opacity (18% for the fine grid at region zoom).
- **Water** (`water`, `water-line`): sea fill behind the map, lakes, river strokes, and the italic tracked sea labels.

### Tertiary
- **Contour Brown** (`contour` / `contour-night`): the "listening / waiting" state. Receive and wait LEDs in the net bar, field-condition chips, operator hints in the log and tutorial, and the `contour-soft` tint behind system log lines.
- **Vegetation Green** (`veg`, `veg-line`): the home-country land fill (Latvia) and the halo behind city lettering.
- **Signal Green** (`ok` / `ok-night`): success only. The online dot, the idle net LED, the done mark on a mission label, the tutorial "correct" status.
- **Annotation Red** (`red` / `red-night`): transmitting and faults. The TX LED, offline dot, danger buttons, MASTER warning and failure panels, tutorial "wrong" status, invalid callsign preview, and the checkpoint marks in the briefing plan list. `red-soft` is its tint for those panels.

### Neutral
- **Map Paper** (`paper` / `paper-night`): the page ground, top bar, net bar, legend strip and dock.
- **Sheet White** (`sheet` / `sheet-night`): raised paper inside a neatline: briefing sheet, current-transmission box, tutorial card, in-mission brief, annotation boxes, modal.
- **Secondary Ink** (`ink-2`) and **Tertiary Ink** (`ink-3`): secondary text, keys in key/value rows, column labels, timestamps, hints.
- **Rule** (`rule`) and **Soft Rule** (`rule-soft`): hairline separators between sections and rows; `rule-soft` also serves as the hover wash on controls.
- **Neighbour Land** (`land`, `land-line`): countries around Latvia, drawn quieter than the home sheet.
- **Scrim** (`scrim` / `scrim-night`): the dim behind modals.
- **LCD Glass** (`lcd-glass`) and **LCD Ink** (`lcd-ink`): the handset display only. Hardware colours, identical in both themes, because the radio does not change with the page.

### Named Rules
**The Map Job Rule.** Every hue on screen must answer "what would this be on a printed map?" Blue is water, grid or friendly; green is land or a good signal; brown is contour or a waiting net; red is annotation. A colour without a map job does not ship.

**The Red Key Rule.** Red means the trainee is keyed or something is wrong. It is never decoration, never a brand accent, never a highlight for emphasis.

**The Two Sheets Rule.** Day and night are separate, complete palettes with the same token names. Night hues are lifted for legibility on slate (friend `#2a6797` becomes `#78b2db`, contour `#8a5a2b` becomes `#cfa06a`), not inverted. Any new token is defined in `:root`, in `:root[data-theme="dark"]`, and in the `prefers-color-scheme: dark` block together.

## Typography

**Display Font:** Barlow Condensed 500/600/700, self-hosted (OFL), latin and latin-ext subsets for Latvian diacritics (with Arial Narrow, sans-serif)
**Body Font:** the platform system sans (ui-sans-serif, -apple-system, Segoe UI, Roboto)
**Label/Mono Font:** the platform monospace (ui-monospace, SF Mono, Cascadia Mono, Menlo, Consolas)

**Character:** Barlow Condensed reads as map lettering and stencilled equipment marking: narrow, upright, confident in caps. The system sans keeps paragraphs native and quiet on the phone. Mono appears only where a value must line up.

### Hierarchy
- **Display** (700, 34px, line-height 1): the mission name heading the briefing sheet. Modal titles use the same face at 26px; the wordmark at 22px.
- **Headline** (700, 25px, line-height 1.12; 21px when the viewport is under 720px tall): the transmission currently on the net, the one thing on the radio screen at full size.
- **Title** (700, 20px, line-height 1.1): briefing section heads, labels over modal fields, the callsign in the ID line, the map badge place name (22px).
- **Transmission** (600, 17px, line-height 1.3, 0.01em): every radio line that is not the current one: briefing examples, packet values, authentication table cells, tutorial model answers (21px/700 when it is the line to say), master-failure quotes.
- **Label** (600 to 700, 15 to 20px, 0.02 to 0.04em): buttons, segmented options, dock buttons, station names in the log, legend title, city and pack names on the map.
- **Body** (400, 15px, line-height 1.5, tabular figures on): reading text, the log's words column at 14px, briefing prose capped at 62ch.
- **Note** (400 to 600, 12 to 14px): metadata, key labels, hints, status chips.
- **Figure** (mono, 10 to 12px): times in the log, the briefing margin coordinates, map ruler ticks, mission numbers inside frames, plan and legend step numbers, the net latency, the handset LCD (11px, 800, uppercase).

### Named Rules
**The Lettering Rule.** Names, labels and anything said on the net are lettered in Barlow Condensed. Prose that explains is set in the system sans. If it would be spoken over the radio, it is condensed.

**The Figures-Only Mono Rule.** Monospace is reserved for coordinates, times, counts and step numbers. Never use it for words, transmissions or labels.

**The One Body Size Rule.** Reading text is 15px everywhere; secondary text steps down to 13 or 14px. Only the current transmission is allowed to be large.

## Layout

A single phone column, max 560px wide, centred; at 600px and wider the column gains 2px ink side borders so the sheet reads as a sheet on the desktop. The shell is a full-height flex column (`100dvh`): sheet collar at top, the active view filling the middle, fixed bars below.

Horizontal gutter is a 16px pad everywhere. Vertical rhythm is built from 8, 12, 14 and 18px steps; rows in lists and logs run 6 to 9px top and bottom with a hairline between them.

Screen grammar:
- **Map home:** an ID line (callsign) under the collar, then the full-bleed map with an 18px paper margin ruler on its top and left edges carrying graticule figures. Overlays sit on the map: a legend box top-left, a back button bottom-left, a zoom stack bottom-right, a centred hint.
- **Briefing:** one neatlined sheet with a mono coordinate margin, a display heading, then bounded sections separated by hairlines. The start button sits in a sticky bar that fades the paper in from transparent.
- **Radio:** net bar, current transmission box, the log, the legend strip, the dock. The log is a fixed three-column grid (40px time, 66px station, flexible words); rows arrive, columns never move. The dock is a three-column grid: Brief, the handset, Type.

Breakpoints: 600px min-width (side neatlines, centred modal); 720px max-height (compact handset 92x193, transmission at 21px, shorter panels); 360px max-width (briefing example rows stack). Safe-area insets pad the collar and dock.

## Elevation & Depth

The world is flat printed paper. Depth is drawn with lines: the 2px neatline for the sheets that matter, a 1.5px ink border for controls and annotation boxes, hairlines for separation, and a step from `paper` to `sheet` for anything framed. No card, panel or modal casts a shadow; the modal is lifted only by its 2px neatline and the scrim behind it.

### Shadow Vocabulary
- **Handset at rest** (`filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.28))`): the rendered radio, the one physical object in the world.
- **Handset keyed** (`filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.3))`): the shadow tightens as the radio sinks under the thumb.

### Named Rules
**The Paper Is Flat Rule.** Surfaces of the sheet never take box shadows. Shadow belongs only to the handset, because it is an object held above the paper, not a part of it.

## Shapes

Square-shouldered, map-like geometry with small, functional radii. Neatlined sheets (briefing, current transmission, tutorial, in-mission brief, failure panel) have square corners. Mission frames, legend steps and plan marks use a 2px corner, like a printed unit frame. Annotation boxes, chips and status tags use 3px. Tappable controls (buttons, inputs, segmented control, dock buttons, zoom stack) use the 6px control radius. The modal alone uses 8px. Circles are semantic: the pack objective, checkpoints in the legend and plan, step counters in briefing lists, and status dots.

Stroke weights are a fixed set: 2px for neatlines and mission frames, 1.5px for control and annotation borders, 1px for hairline rules. Map geometry uses non-scaling strokes so lines keep their weight at every zoom.

## Components

### Buttons
Lettered, inked, blunt.
- **Shape:** control radius (6px).
- **Primary:** ink fill, paper text, Barlow Condensed 20px/700, 52px minimum height, full width. Hover shifts the fill to friendly blue over 0.15s. Disabled drops to 45% opacity.
- **Outline:** transparent with a 1.5px ink border, 18px/600, 44px minimum; hover washes with `rule-soft`.
- **Danger:** outline in annotation red.
- **Icon button:** 40px square, `ink-2` glyph at 22px, hover wash `rule-soft`, pressed `rule`.
- **Focus:** a 2px friendly-blue outline at 2px offset on every focusable element.

### Segmented Control
Mode choice (STANDARD, TUTORIAL, MASTER) as one inked bar: three equal cells inside a 1.5px ink border at the control radius, cells divided by 1px ink rules. The selected cell is filled ink with sheet text; unavailable modes are struck through in `ink-3`. One description line sits under the control, never per cell.

### Chips
- **Mode chip:** ink fill, paper text, 13px/600, 3px radius.
- **Field-condition chip:** 1px contour border and contour text.
- **Log tag:** 1px rule border, 11px `ink-3` text.
- **Tutorial status:** `ok-soft` with ok text, or `red-soft` with red text.

### Cards / Containers
There are no cards. There are sheets.
- **Corner Style:** square.
- **Background:** `sheet` on `paper`.
- **Border:** 2px ink neatline (2px red for the MASTER failure panel).
- **Internal Padding:** 12 to 18px; sections inside a sheet are separated by 1px hairlines with 18px vertical padding.
- **Margin strip:** the briefing sheet opens with a mono coordinate strip under a 1px ink rule.

### Inputs / Fields
- **Style:** 1.5px ink border, control radius, `sheet` fill (the callsign field sits on `paper`), lettered in Barlow Condensed 18px/600 (callsign 22px/700, uppercase, 0.03em). Placeholder in `ink-3`.
- **Focus:** the global 2px friendly-blue outline.
- **Error:** the callsign preview turns `red-soft` with red sans text.

### Navigation
- **Sheet collar:** wordmark in Barlow Condensed 22px/700, link status dot and label, language toggle lettered at 16px/700, theme toggle, closed by a 2px ink neatline.
- **Dock:** Brief and Type buttons flank the handset, lettered at 17px/700 with a 24px glyph; the open panel's button is underlined 2px at 4px offset. A hint line in 12px `ink-3` sits under the dock.

### Legend Strip
The plan of the exchange as map symbols, between the log and the dock. A lettered title, then 22px step marks with mono numbers: squares for ordinary steps, circles for checkpoints. A done step fills ink; the current step turns friendly blue with a 2px `friend-soft` outline. A key at the right ("circle: checkpoint") explains the symbols in 12px `ink-3`.

### Map Symbology
- **Sheet:** home country in vegetation green with an ink border; neighbours in quiet land tone; off-sheet area painted paper; the frame drawn as a 2px ink neatline; graticule in grid blue.
- **Pack objective:** a 14px ink dot ringed in sheet colour with a thin outer ink ring, labelled by a sheet annotation box (1.5px ink border, 3px radius, name 17px/700, mission count in mono behind a hairline). It steps aside once its missions are spread.
- **Mission frames:** 26x20px friendly-unit frames, 2px friendly-blue border, 2px corner, mono two-digit order number. Done missions fill blue with sheet numerals. Frames spring in from scale 0 with an 80ms stagger; their name labels follow with a 60ms stagger and carry a green done mark.
- **Cities:** square ink marks (4px, or 7px for cities over 200 000) with condensed labels haloed in vegetation green, revealed by zoom.
- **Seas:** italic, 0.18em tracked condensed lettering in water-line blue.
- **Legend box:** the place name and coordinates in a sheet annotation box at top-left, like a title block.

### Handset (Signature Component)
A generated raster walkie-talkie (`public/assets/handset.png`, 116x243px, 92x193 on short screens) whose side key is the push-to-talk control. Live regions are positioned in percentages measured against the artwork:
- **LCD** (left 24.8%, top 38.2%, 56.6% x 11.6%): `lcd-glass` with `lcd-ink` mono status, 11px/800 uppercase (NET OPEN, TX).
- **LED** (left 57.4%, top 31.4%): unlit at rest; a red radial glow while keyed; green while receiving; blinking amber while waiting.
- **Side key** (left 0, top 43%, 12.2% x 16.8%): cropped from the same image; while held it slides into the housing (translateX 7px, scaleX 0.55, brightness 0.6) and a dark seam appears.
- **Pressed body:** the whole radio sinks (translateY 3px, scale 0.985) with a tighter shadow over 0.12s. Release plays the squelch.

### Motion
Motion is mechanical and short. State changes run 0.08 to 0.4s; anything that appears uses the spring-out curve `cubic-bezier(0.16, 1, 0.3, 1)`. Waiting states blink in two hard steps per second, like an LED, never pulse smoothly. Under `prefers-reduced-motion` every animation and transition collapses to 0.01ms.

## Do's and Don'ts

### Do:
- **Do** frame important sheets with the 2px ink neatline and separate everything inside with 1px hairlines.
- **Do** letter names, labels and every transmission in Barlow Condensed; keep reading text in the 15px system sans.
- **Do** keep mono for figures only: times, coordinates, counts, step numbers.
- **Do** give every hue a map job: ink objective, friendly-blue mission frames, green land and success, brown contour and waiting, red for transmit and faults.
- **Do** show only the current transmission at full size (25px); every other line is 17px or smaller.
- **Do** keep the log in fixed columns (40px time, 66px station, flexible words).
- **Do** define every new colour token in both themes at once, under the same name.
- **Do** keep tap targets at 44px or more (the map hit area is 48px).

### Don't:
- **Don't** build the dark terminal with neon green, and don't build chat bubbles; transmissions are lettered lines in a ruled log.
- **Don't** put box shadows on sheets, panels, chips or modals; only the handset casts a shadow.
- **Don't** use red for emphasis, branding or decoration; it belongs to transmitting and faults.
- **Don't** set words, labels or transmissions in monospace.
- **Don't** add hues outside the map palette, gradients on surfaces, or glows other than the handset LED.
- **Don't** animate with smooth pulses or long easing; waiting blinks in hard steps, and everything respects reduced motion.
