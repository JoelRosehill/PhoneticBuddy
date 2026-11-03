# PhoneticBuddy — Plan

**Status: v3 built and running.** The radio loop, operator, map and debrief are
done. v3 added the tutorial and master modes, an in-mission instructions panel
that stays open while you talk, simulated field conditions, operator voice
presets, and a documented mission-authoring workflow.

**One line:** a web page that behaves like a tactical radio, where you key the
mic, speak a real NATO voice-procedure transmission, and an AI operator on the
other end answers in character — with its reply spoken back through the same
radio.

---

## 1. What v3 is (and is not)

**In v3**
- Push-to-talk voice loop: hold a key on the phone → speak → release → reply
- AI acting as the opposing station, holding a hidden mission state
- Radio-authentic audio: narrowband filter, noise, squelch, clipping
- **Categorised missions.** Starter missions at Riga, field conditions at
  Jēkabpils.
- **A briefing that teaches**: overview, what to expect, worked examples, a
  mission plan with checkpoints and a mode selector.
- **Three run modes**: `STANDARD`, `TUTORIAL` (every message explained, with a
  model reply) and `MASTER` (strict format, restart on failure, exact mistakes).
- **An instructions panel that stays open while you transmit.**
- **Simulated field conditions**: rain, fire, explosions, weak signal, static
  and stutter — never in starter missions.
- **Operator voice presets**, chosen by the player and applied server-side.
- **Your own callsign**, set in letters and spoken as NATO words.
- **A mission builder contract** (`docs/MISSION_BUILDER.md`) with variables,
  plans, tutorial steps, master rules and environments.
- Scored debrief at the end, public HTTPS

**Not in v3** (deliberately deferred)
- Coordinate plotting, moving markers on the map → later
- Multiplayer nets, recording library, mission editor UI → later
- A local LLM. Justified below.

---

## 2. Hardware verdict

| Resource | Reality | Consequence |
|---|---|---|
| CPU | i7-9700K, 8 threads | Fine for STT, TTS, web server |
| RAM | 16 GB, ~7 free | A 7B local model would take 5 GB and still be slow |
| GPU | Radeon R7 240 | Unusable for inference |
| Disk | 814 GB free | No constraint |
| Network | DeepSeek API reachable | Cloud LLM is viable |

**Decision: DeepSeek API for the brain, local CPU for speech.**
A local 7B at ~5 tok/s would make every reply feel dead; the API answers in
under two seconds at a cost of well under a cent per exercise. Speech stays on
this box so latency and privacy are controlled.

---

## 3. Stack

| Layer | Choice | Why |
|---|---|---|
| Web server | Node 24 + Express | Already installed, one process, no build step |
| Frontend | Plain HTML/CSS/JS, no framework | One radio panel; a framework would be overhead |
| LLM | `deepseek-chat`, JSON mode, temp 0.5, max_tokens ~200 | Fast, cheap, reliable JSON |
| TTS | Edge neural voices (`en-US-GuyNeural`), local SAPI **David** as offline fallback | Neural is intelligible through heavy filtering; David always works |
| STT | whisper.cpp `base.en` → `small.en` if accuracy needs a lift | CPU-friendly, ships as a single binary |
| Audio FX | Web Audio API in the browser | Bandpass 300–3000 Hz, noise bed, AGC, squelch tail — real radio sound, zero server cost |
| Storage | Flat JSON files in `missions/`, session logs in `logs/` | No database needed at this scale |

Radio effect chain, applied in the browser to every incoming clip:

```
TTS audio → high-pass 300 Hz → low-pass 3000 Hz → soft clip
→ band-limited white noise bed → squelch click on open/close
```

This single step does more for realism than any model choice.

---

## 4. Architecture

```mermaid
flowchart LR
  P["Phone browser<br/>missions + briefing + radio UI"] -->|"PTT WAV"| S["Node server :4321"]
  S -->|"WAV"| W["whisper.cpp STT"]
  W --> C["Conversation engine<br/>prompt + mission + history"]
  C -->|"chat completions"| D["DeepSeek API"]
  D --> C
  C -->|"transmission text"| T["TTS<br/>Edge / SAPI"]
  T -->|"mp3"| P
  S --- F[("missions/*.json<br/>logs/*.jsonl")]
```

Endpoints:

| Route | Purpose |
|---|---|
| `GET /` | Missions, briefing and radio UI |
| `GET /api/missions` | Categories and public mission metadata |
| `POST /api/session` | `{missionId, variant}` → session + the player's packet |
| `POST /api/turn` | Text or WAV in → operator JSON out + TTS audio |
| `POST /api/debrief` | Session → scored report |
| `POST /api/reset` | Same mission, new run (re-shuffles LIVE details) |

Latency budget per exchange: STT 1.0 s + LLM 1.2 s + TTS 0.5 s ≈ **2.7 s**.
Acceptable because the squelch tail and the operator's "STANDBY" cover it.

---

## 5. Missions for v2

Each is a JSON file with a `base` (callsigns, net, brief, objectives, ground
truth, player packet) and two variants.

1. **Radio Check & Authentication** (intro) — open the net, pass a radio check,
   authenticate, report a grid, close with OUT.
2. **Spelling & Grid** (intro) — spell the callsign with the NATO alphabet and
   pass a grid one digit at a time, against a board that is wrong.
3. **Readback & Message Handling** (operator) — copy a MESSAGE, SEND, then read
   back grid, time and frequency before being cleared to move.

**Variant design.** `DRILL` freezes the figures in the mission file, so the
exchange is identical every run and the eval harness can script exact lines.
`LIVE` keeps the base and lists `fields` by *type*, and `details.mjs` asks
DeepSeek for fresh values, validating each against a strict radio format with a
local fallback for anything malformed or duplicated.

---

## 6. Build order

| Phase | Deliverable | Done when |
|---|---|---|
| 0 | Role spec + prompt (`prompts/radio-operator.md`) | **Done** |
| 1 | Server skeleton, text-only turn loop, scenario JSON | You can type a transmission and get an in-character reply |
| 2 | TTS + radio DSP + PTT button | Reply *sounds* like a radio, < 3 s after release |
| 3 | whisper.cpp STT + PTT capture | Fully hands-free loop on the iPhone |
| 4 | Debrief scoring + 3 missions + session logs | A full exercise can be run and scored |

Phase 1 is the checkpoint that matters: if the dialogue does not feel like a
real net, no amount of audio polish saves it.

---

## 7. Prompt quality gate

A small harness (`scripts/eval-prompt.mjs`) replays 12 scripted player turns
against all three missions in their DRILL variant and asserts on every AI reply:

- ends in `OVER` or `OUT`, never both
- under 20 words, no markdown, no paragraphs
- digits written phonetically (`NINER`, not `9`)
- no `OVER AND OUT`, and never `WILCO` from the station that issued the order
- a correct spelling is accepted, not bounced back as `WRONG`
- a correct readback closes with `CLEARED TO MOVE`
- a completed net is not reopened with new traffic

This runs on every prompt edit. It is the cheapest way to stop the operator
slowly drifting back into chatbot habits — and it has already caught two
inverted-procedure bugs that read fine in isolation.

---

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Microphone needs HTTPS** — `getUserMedia` is blocked on plain `http://` on iOS | Blocks phase 3 | Serve a self-signed cert on the LAN, or reuse an existing tunnel/domain. **Needs your call.** |
| whisper.cpp on Python-free Windows | Setup friction | Use the prebuilt Windows binary; no build toolchain needed |
| DeepSeek JSON mode occasionally wraps output | UI jank | Server-side parse with one repair retry, then raw text fallback |
| TTS latency spikes | Breaks rhythm | Cache each phrase's audio; pre-generate stock replies ("STANDBY", "ROGER") |
| Operator replies drift long | Kills realism | Word-count check in the eval harness + hard limit in prompt |
| Build fatigue — radio UI is fun to over-polish | Delays v1 | Phase 2 ships with one panel and four controls. Nothing else. |

---

## 9. What I need from you to start

1. **DeepSeek API key** — goes in `.env`, never committed.
2. **Phone access method** — self-signed HTTPS on the LAN, or expose it through
   a tunnel you already use? This decides whether voice works on the iPhone.
3. **Accent** — British operator (`en-GB-Ryan`, the classic) or American
   (`en-US-Guy`)? Affects voice choice only.
4. **Confirm scope** — voice-first, 3 missions, no maps in v1.

Approve and I will start with Phase 1: server skeleton plus the live dialogue
loop, so you can test the operator's manners before any audio is built.
