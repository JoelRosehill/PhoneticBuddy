---
version: 1
slug: "public-index-html"
primary_target: "public/index.html"
related_targets: ["public/app.js","public/styles.css","public/map.js"]
---

# Surface: PhoneticBuddy web app (public/index.html)

Scope: the whole phone-first app: map home, briefing, mode choice, radio screen, debrief, callsign editor. Mode: Operate. Build path: code-led.

Audience and job: Latvian reservists and trainees practising NATO voice procedure on their phone, indoors. Job: pick a mission, learn the exchange, run it on the net, read the debrief.

Constraints: light and dark themes (system default plus a manual toggle saved on the device); EN and LV interface; push-to-talk and typed fallback unchanged; no build step; map geometry stays generated.

Memorable moment: holding the PTT key on a rendered walkie-talkie; the LED turns red, the display reads TX, release gives the squelch click.

Unresolved: Latvian speech recognition needs a multilingual whisper model (server follow-up).

## Direction contract

THESIS: Every screen is a sheet of a 1:50 000 military map: neatline, grid margin, legend. It refuses the dark terminal with neon green and the chat-bubble learning app.

OWN-WORLD: Cool map-paper ground (day) or night-map slate (dark); black ink; contour brown, vegetation green, water blue as the only hues, each with a map job; annotation red only for transmitting and errors. Condensed map-lettering face for names and labels, system sans for reading, tabular mono only for figures. Hairline grid, 2px neatline, no cards with shadows.

STORY: The trainee sees Latvia as a map sheet, taps a pack, reads a short modular briefing, keys the handset, and always sees the next transmission they must say.

FIRST VIEWPORT: Radio screen: sheet collar with mission name, net and mode; next transmission at full size; a fixed-column log (time, station, words); the legend strip at the bottom holding checkpoint symbols beside the walkie-talkie, whose side key is push-to-talk.

FORM: Topographic Sheet, my ranked candidate 1 (pick card), seed:254058633ac52ae0. Kept disciplines: next transmission only at full size; fixed log columns; one body size; bounded briefing modules; completed missions marked on the map.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
