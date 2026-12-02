<h1 align="center">PhoneticBuddy</h1>

<p align="center">
  <em>A tactical radio trainer: key the mic, speak real NATO voice procedure, and get an AI operator reply.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/runtime-node.js-3c873a?style=flat-square&labelColor=0a0a0a&logo=node.js&logoColor=white">
  <img src="https://img.shields.io/badge/server-express-000000?style=flat-square&labelColor=0a0a0a&logo=express&logoColor=white">
  <img src="https://img.shields.io/badge/speech-whisper-8a8a8a?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/client-pwa-5a0fc8?style=flat-square&labelColor=0a0a0a">
</p>

---

A web page that behaves like a tactical radio. You key the mic, speak a real
NATO voice-procedure transmission, and an AI operator on the other end answers
in character — through the same radio.

**Live:** https://phonetic.84-15-193-24.sslip.io

---

## What works now (v3)

- **Missions, not loose scenarios.** Two packs: *Starter missions* at Riga, and
  *Field conditions* at Jēkabpils for the weather/radio demo.
- **A map, and nothing else.** There is no mission list. Latvia opens as the
  country view; tap a pack and the map flies in, spreading it into coloured
  mission points. Tap one to open its briefing. The map ships its own geometry,
  so there is no tile server or API key.
- **Three ways to run a mission.**
  - `STANDARD` — as briefed, live operator, no coaching.
  - `TUTORIAL` — every operator message is explained before you answer, with a
    model reply and a hint. Finish it to unlock confidence for the real run.
  - `MASTER` — strict format (`CALLSIGN + PROWORD + READBACK`). One miss ends
    the run, tells you exactly what was wrong, and requires a restart.
- **A briefing that teaches.** Situation, what to expect step by step, worked
  radio examples, a mission plan with checkpoints, and the mode selector.
- **A theory library behind the missions.** Every command has its own entry —
  radio check, authentication, grid reference, contact report, readback, fire
  mission — explaining what it does, why it matters, when to use it, its
  structure, its prowords, three worked use cases with real transmissions, and
  the mistakes that get people killed. Missions **pin** the theories they need
  (`"theories": [...]` in the mission file), so the same entry is reused as new
  missions are added. Cards open in the briefing and in the in-mission Brief.
- **A brief for the run, not a script.** The in-mission Brief holds only what the
  run needs: callsigns, net, time, the authentication table and your figures
  (from `player_intel_template`, minus its notes). It fills the screen and
  push-to-talk stays live while it is open. The briefing before the mission is
  where the theory lives.
- **No text on the net by default.** The radio screen is just the handset; the
  Log button shows the transcript and the choice is saved on the device.
- **Field conditions.** Rain, fire, explosions, weak signal, static and stutter,
  mixed in the browser. Every net has an analog channel by default (hiss, crackle, squelch,
  the odd drop-out); missions add ambience and firing from a sound catalogue.
- **Operator voice presets.** Calm male, tense female, field radio, drill
  instructor — saved on the device and applied server-side.
- **Your own callsign.** Set it once in letters (`JR`, `J R`) and it is spoken
  as NATO words (`JULIETT ROMEO`) everywhere. Stored on the device.
- Push-to-talk on the phone, or type a transmission if the mic is refused
- Local whisper STT, radio DSP in the browser, scored after-action report

| # | Mission | Pack | Teaches |
|---|---|---|---|
| 1 | Radio Check & Authentication | Starter | opening a net, signal reports, challenge/reply |
| 2 | Spelling & Grid | Starter | NATO alphabet, digit words, grid digit-by-digit |
| 3 | Readback & Message Handling | Starter | MESSAGE/SEND, full readback, ROGER vs WILCO |
| 101 | Field Conditions & Fire Mission | Field conditions | contact report, fire mission, working a weak net |

## Setup

Needs Node 24 on Windows (speech uses `whisper-cli.exe` and SAPI).

```powershell
npm install
copy .env.example .env      # then fill in DEEPSEEK_API_KEY and PUBLIC_HOST
```

The speech binaries and model are too large for git and are gitignored:

- `bin/whisper/Release/`: whisper.cpp v1.7.6, the prebuilt Windows BLAS build
  (`whisper-blas-bin-x64.zip` from the whisper.cpp GitHub releases).
- `models/`: a whisper.cpp model from `huggingface.co/ggerganov/whisper.cpp`.
  `ggml-small.en-q5_1.bin` (181 MiB) is recommended: it hears accented,
  natural-speed speech far better than `ggml-base.en.bin` (148 MiB), at about
  two to three seconds a turn. The server uses the best one it finds, in this
  order: `ggml-small.en.bin`, `ggml-small.en-q5_1.bin`, `ggml-base.en.bin`.
  `/api/health` reports which as `sttModel`.

`WHISPER_BIN` and `WHISPER_MODEL` in `.env` point elsewhere if you keep them
outside the project. Without them the server still runs; typed transmissions
work and `/api/health` reports `stt: false`.

### How speech becomes text

1. The browser sends your recorded audio. Its own dictation is not used when
   the server has a model: it is generic English and hears "Bro 21".
2. A clip with no speech clearly above its noise floor is dropped before it
   reaches whisper (silence becomes "YOU" otherwise), and so are the phrases
   whisper invents for silence.
3. Whisper runs with a prompt naming this net's callsigns.
4. `server/lib/radiotext.mjs` corrects what is left by sound and position:
   after THIS IS, I SPELL, I AUTHENTICATE or GRID only a NATO or digit word
   can stand, so an unknown word there becomes the one it sounds most like
   (JULIOUS to JULIETT). Words elsewhere are left alone.

`node scripts/stt-confusions.mjs` checks step 4 on hundreds of plausible
mishearings; `node scripts/stt-bench.mjs` measures whisper itself;
`node scripts/stt-gate-check.mjs` checks the silence gate. Each spoken turn logs
what was heard and what it was corrected to in `logs/sessions.jsonl`.

## Run it

```powershell
npm start            # http://0.0.0.0:4321
npm run dev          # same, with reload
npm run eval         # prompt regression gate, needs the server running
```

The server is already running detached. After a reboot, start it again with one
command from the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\launch.ps1
```

That stops anything on port 4321, starts the server from this directory, prints
the health line and re-attaches the public hostname. Doing it by hand is:

```powershell
npm start
node scripts/attach-caddy.mjs
```

`attach-caddy.mjs` is idempotent and only needed if Caddy restarts, because the
route lives in Caddy's runtime config (its Caddyfile is not writable by this
account). It talks to the admin API over plain HTTP — Node's `fetch` adds an
`Origin` header that Caddy rejects with 403.

## Interface

- **Light and dark.** The page follows the phone setting; the sun/moon button in
  the header overrides it and the choice is saved on the device (`pb-theme`).
- **English and Latvian.** The LV/EN button switches the interface; the choice is
  saved (`pb-lang`) and defaults to the browser language. Strings live in
  `public/i18n.js`. Radio procedure stays in English, and mission text comes
  from `missions/*.json`, which is English only for now.
- **The look** is a 1:50 000 map sheet: neatline, grid margin, map lettering
  (Barlow Condensed, self-hosted in `public/fonts/`, OFL). Product facts are in
  `PRODUCT.md`; the design direction is in `.impeccable/surfaces/`.
- **The walkie-talkie** (`public/assets/handset.png`) is a generated
  illustration; its prompt is embedded in the PNG. Its screen, LED and side key
  are positioned over the artwork in `styles.css` (`.hs-lcd`, `.hs-led`,
  `.hs-key`); regenerate them together if the image changes.
- Finished missions are remembered on the device (`pb-done`) and filled in on
  the map.

## Caching and Safari

There is no build step, so the server stamps the asset URLs with a hash of the
frontend files (`?v=f55a1350`) and serves everything with `Cache-Control:
no-cache`. Without that, Safari happily keeps an hour-old `app.js` and runs it
against a newer `index.html`, which shows as a blank page after an update.
`GET /api/health` reports the current `build`.

To check the page in the engine Safari actually uses:

```powershell
npm i --no-save playwright
$env:PLAYWRIGHT_BROWSERS_PATH="$PWD\.pw-browsers"
npx playwright install webkit
node scripts/webkit-check.mjs http://127.0.0.1:4321/ outputs/shots/webkit.png
```

It reports console errors, layout sizes and drives the pack → mission → briefing
flow. Remove `.pw-browsers` afterwards; it is only a test fixture.

Touch behaviour (tap a pin, drag from a pin, drag the background) is checked
with real input events through Edge:

```powershell
node scripts/touch-test.mjs
```

## How a turn flows

```
mic (PTT) -> WAV 16k -> /api/turn -> whisper.cpp -> DeepSeek -> Edge TTS
          -> browser DSP (300-3000 Hz bandpass, soft clip, noise bed, squelch)
```

Measured on this machine: STT ~3 s with the small model (~1 s with base.en), LLM ~1.4 s, TTS ~0.5–1.7 s once warm. On the synthetic benchmark the small model leaves 0.3% word errors after correction against 7.7% for base.en under harsh conditions; set WHISPER_MODEL to the base file if speed matters more.

## Checks

```powershell
npm run check           # lint + format check + unit tests, no server needed
npm test                # unit tests only (test/*.test.mjs)
npm run format          # apply Prettier
npm run eval            # operator prompt regression (14 scripted turns)
node scripts/merge-check.mjs   # catalogue, tutorial walkthrough, master fail+restart, audio
node scripts/touch-test.mjs    # real touch: pack tap, mission tap, drag
node scripts/complete-check.mjs # every mission completes when played to its script
node scripts/stt-bench.mjs     # speech recognition word error rate on radio phrases
```

## How a mission becomes a run

The full authoring contract is in `docs/MISSION_BUILDER.md`. In short:

```
missions/<id>.json
  briefing        overview, expect[], radioExamples[] (prompt/reply/explain)
  modes           standard | tutorial.steps[] | master rules
  missionPlan     ordered steps, some marked as checkpoints
  variables       every {{placeholder}} used anywhere in the file
  environment     sound preset, weather, radio channel, ambience[], events[]
  voicePresets    which operator voices the mission allows
  base            callsigns, net, ground truth, player packet

  variants.drill.details     the frozen numbers — same every run
  variants.live.fields       {name: type} -> AI generates fresh values
```

`server/lib/details.mjs` asks DeepSeek for the LIVE values, then validates every
one against a strict radio format (`grid` is six digit words, `time` is four
digit words then ZULU, and so on). Anything malformed or duplicated is replaced
with a locally generated value, so a bad completion can never reach the operator
as a nonsense grid.

## Layout

```
server/index.mjs              routes and the turn pipeline
server/lib/missions.mjs       catalogue, run builder, template interpolation
server/lib/comm-format.mjs    strict MASTER format validation + exact mistakes
server/lib/callsign.mjs       letters -> NATO words, board-error callsign
server/lib/details.mjs        LIVE detail generation, validation, local fallback
server/lib/prompt.mjs         loads the role spec, builds the scenario block
server/lib/deepseek.mjs       chat completions + debrief generation
server/lib/tts.mjs            Edge neural voices, cached, SAPI fallback
server/lib/stt.mjs            whisper.cpp wrapper + radio transcript normaliser
server/lib/radiotext.mjs      corrects speech to radio words and this net's callsigns
server/lib/rate-limit.mjs     per-IP limiter on the routes that spend credit
test/                         unit tests (node:test), run by npm test
server/lib/sessions.mjs       session state, protocol metrics, scoring
prompts/radio-operator.md     THE ROLE SPEC — the actual product
missions/*.json               base situation + drill/live variants + map point
public/                       map, missions, briefing, radio UI, audio DSP
public/map.js                 pan/zoom camera, multi-pack pins, pack expansion, grid margin
public/i18n.js                interface strings, English and Latvian
public/assets/, public/fonts/ handset illustration, Barlow Condensed
public/soundscape.js          sound catalogue: presets, ambience, events, radio channel
public/effects.js             Web Audio renderer for a soundscape, plus the rain/fire overlay
public/geo/baltics.json       Latvia + neighbours (built by scripts/build-geo.mjs)
bin/whisper/                  whisper.cpp v1.7.6 (prebuilt, BLAS)
models/                       speech recognition models (small.en preferred)
scripts/eval-prompt.mjs       asserts the operator never drifts into chatbot mode
scripts/build-geo.mjs         rebuilds the map geometry from Natural Earth
scripts/turn-probe.mjs        manual multi-turn probe
scripts/shot.mjs              phone-sized screenshots over the DevTools protocol
```

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | liveness, build hash, modes, voice presets |
| `GET` | `/api/missions?callsign=` | `{missions, categories}` — mission copy + pack metadata |
| `GET` | `/api/missions/:id` | one public mission |
| `POST` | `/api/session/start` | `{missionId, mode, voicePreset, callsign}` |
| `POST` | `/api/session/:id/turn` | text or WAV → reply + tutorial feedback / master checks |
| `POST` | `/api/session/:id/restart` | restart a master run |
| `POST` | `/api/session`, `/api/turn` | legacy v2 routes kept for the scripts |
| `POST` | `/api/debrief` | score, metrics, written after-action |

## Editing behaviour

- Voice procedure, prowords, tone, output contract: `prompts/radio-operator.md`
- A mission's situation, ground truth, and what the player may know:
  `missions/*.json`. `player_intel_template` is shown; `ground_truth_template`
  never is.
- Mission text may use `{{player_callsign}}` (the player's own callsign) and
  `{{board_callsign}}` (a deliberately wrong version, for the spelling mission).
  Both are resolved per run, so never hardcode ALPHA WUN WUN in a template.
- To add a mission: read `docs/MISSION_BUILDER.md`, then drop a file in
  `missions/` with briefing, modes, missionPlan, variables, environment and a
  `map` point. It appears on the map automatically.
- Voice presets are resolved server-side (`VOICE_PRESETS` in `server/lib/tts.mjs`)
  and applied to both Edge TTS and the SAPI fallback.
- Sound is described per mission in `environment` (presets, ambience, events,
  radio channel) against the catalogue in `public/soundscape.js`, and rendered
  by `public/effects.js` with Web Audio; nothing is downloaded. See section 8
  of `docs/MISSION_BUILDER.md`.
- The map geometry is generated, not hand-drawn: `npm run geo` downloads
  Natural Earth country outlines, lakes, rivers and populated places, clips them
  to the Baltic box and writes `public/geo/baltics.json`. Close zooms show the
  graticule, rivers, lakes and town names, so the map stays legible away from
  the coast.
- Afterwards always run `npm run eval` — it replays every mission in its DRILL
  variant and catches digital numerals, long transmissions, `OVER AND OUT`,
  markdown leaking into speech, and the operator awarding itself `WILCO`.

## Known caveats

- **The site is public and open.** Anyone with the URL can use it and spend
  DeepSeek credit. Each client IP is capped at `RATE_LIMIT_PER_MIN` costly
  requests (default 40) and the server holds at most `MAX_SESSIONS` sessions,
  but that limits abuse rather than preventing it. Add a passcode before
  sharing it anywhere.
- **Home Wi-Fi may not reach it.** The ZTE router answers its own WAN IP on 443
  from inside the LAN, so hairpin NAT shows its certificate instead. From
  cellular (or anywhere outside) the URL works correctly.
- Transcripts are appended to `logs/sessions.jsonl`. The API key lives in
  `.env` and is gitignored.
