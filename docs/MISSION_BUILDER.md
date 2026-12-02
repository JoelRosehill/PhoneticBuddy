# Mission Builder Workflow

A mission is one JSON file in `missions/`. This document is the build order for a
new mission: what to write, in what order, and what to check before it goes on
the net. It covers the expanded mission schema (briefing, tutorial, master,
variables, plan, environment, voice presets) as well as the runtime fields the
server already reads.

The goal is simple: a player should never have to guess what the radio operator
is about to say, and an author should never have to guess what a mission file
needs.

---

## 1. The ten-minute build

1. **Duplicate the closest mission.** Start from `radio-check.json`,
   `readback.json` or `spell-and-grid.json`; do not start from an empty file.
2. **Set identity.** `id` must match the filename, then set `order`,
   `category`, `title`, `summary`, `teaches`, `difficulty`.
3. **Write the briefing.** `briefing.overview` tells the story and the full
   sequence. `briefing.expect` lists what will happen and what to say.
   `briefing.radioExamples` shows complete prompt/reply pairs with an
   explanation for each.
4. **Declare variables.** Every `{{placeholder}}` used anywhere in the file gets
   an entry in `variables`.
5. **Write the mission plan.** Four to seven steps, each with a stable `id`, an
   observable `instruction`, and a `checkpoint` flag.
6. **Write tutorial mode.** One step per exchange, each with the message heard,
   the model reply, an explanation, and a one-line hint.
7. **Set modes.** `standard` is the normal run. `master` uses the strict format
   and restarts on a failure.
8. **Set the environment.** Pick a sound preset, then weather, radio and any
   extra ambience or events (section 8). Press **Play sample** in the briefing.
9. **Pick voice presets.** Offer the four presets so the player can choose the
   operator's manner.
10. **Fill the runtime block.** `base` and `variants` are still required by the
    server. Validate the whole file (section 13) before committing.

---

## 2. Schema at a glance

```json
{
  "id": "mission-id",
  "title": "Mission Title",
  "briefing": {
    "overview": "Second-person situation and the full shape of the exchange.",
    "expect": ["What happens first", "What you will hear", "What you must say"],
    "radioExamples": [
      {
        "prompt": "The transmission or situation you are answering.",
        "reply": "The complete correct reply.",
        "explain": "Why this reply is correct, proword by proword."
      }
    ]
  },
  "modes": {
    "standard": {
      "enabled": true,
      "label": "STANDARD",
      "description": "Player-facing description of the normal run."
    },
    "tutorial": {
      "enabled": true,
      "steps": [
        {
          "radioMessage": "What is heard, or the situation on the net.",
          "expectedReply": "The complete model reply.",
          "explanation": "What this exchange is doing and why the reply looks like this.",
          "hint": "One line shown before the player answers."
        }
      ]
    },
    "master": {
      "enabled": true,
      "strictFormat": "CALLSIGN + PROWORD + READBACK",
      "restartOnFailure": true
    }
  },
  "variables": {
    "player_callsign": {
      "source": "player",
      "description": "Your callsign, already in NATO words."
    }
  },
  "missionPlan": [
    {
      "id": "stable-step-id",
      "instruction": "One observable action the player must complete.",
      "checkpoint": true
    }
  ],
  "environment": {
    "preset": "forest-patrol",
    "weather": "clear"
  },
  "voicePresets": ["calm-male", "tense-female", "field-radio", "drill-instructor"],
  "theories": ["radio-check", "authentication"],

  "order": 1,
  "category": "starter",
  "summary": "One line shown on the mission card.",
  "teaches": ["Procedure one", "Procedure two"],
  "difficulty": "intro"
}
```

The last five fields (`order`, `category`, `summary`, `teaches`, `difficulty`)
plus `map`, `base` and `variants` are the existing runtime contract. Keep them:
the server still loads missions through `base` and `variants`. `theories` is
optional and pins shared theory entries to the mission (section 12).

### Field rules

| Field | Rule |
| --- | --- |
| `id` | Lowercase kebab-case, identical to the filename without `.json`. Never change it after release; sessions and logs key on it. |
| `order` | Starter missions 1-99. Later packs start at 100. Lower sorts first. |
| `category` | Must match a category registered in `server/lib/missions.mjs`. New categories need a server change. |
| `title` | Short, specific, no mission number. |
| `summary` | One sentence, what the player does, not what they learn. |
| `teaches` | Two to four named procedures. These are the debrief's scoring axes. |
| `difficulty` | `intro`, `operator` or `veteran`. |
| `theories` | Array of theory ids. Each id must match `theories/<id>.json`. Defaults to `[]`. See section 12. |
| `map` | `{ "lat": number, "lng": number }`. Required for map packs. |

---

## 3. Briefing: teach the exchange before the net opens

The briefing is where a player who has never used a radio learns the shape of
the mission. Do not describe the scenario and stop. Name every transmission the
operator will make and give the correct answer to each one.

### `briefing.overview`

Three to six sentences, second person, present tense.

- Who the player is and where they are.
- What the operator wants.
- The sequence, in order: who transmits first, what the operator replies, what
  the player does next, how the net closes.
- A sentence that tells the player where to get help: tutorial mode, examples,
  or the side panel.

Do not put literal code words in the overview if they change between runs; use
`{{placeholders}}` or describe the item ("the reply word from your table").

### `briefing.expect`

A bullet list of things that will actually happen, in order. Each bullet should
answer one of: *what will I hear?*, *what do I say back?*, *what must I not do?*

Aim for six to ten bullets. A good bullet contains a proword and its meaning:

- Good: "HQ says MESSAGE, OVER. That means traffic is waiting. You answer
  SEND, OVER."
- Weak: "Listen carefully to HQ." (No procedure, no answer.)

Always include:

- who transmits first;
- the operator's opening shape;
- how figures are spoken (digit words, not numerals);
- what closes the net (`OUT`) and that it is not answered;
- the rule against `OVER AND OUT`;
- what to do when a word is missed (`SAY AGAIN`), especially in hazard missions.

### `briefing.radioExamples`

Four to six complete exchanges. Each has three parts:

| Key | Contents |
| --- | --- |
| `prompt` | The transmission being answered, or the situation that forces the player to transmit. |
| `reply` | The exact model reply, including callsigns, prowords and `OVER`/`OUT`. |
| `explain` | Why the reply is shaped that way: what each proword does, what mistake it avoids. |

Rules of thumb:

- Show the opening, one middle exchange, one correction or repeat, and the close.
- Never write a reply that only says "acknowledge" if the correct action is a
  readback.
- Explain the difference between similar prowords (`ROGER` vs `WILCO`,
  `OVER` vs `OUT`, `SAY AGAIN` vs `I SAY AGAIN`) the first time they appear.
- Use `SAY AGAIN` as a normal request, never as an apology.
- In a mission with static, include one example where a transmission is cut and
  the correct reply is `SAY AGAIN, OVER.`

---

## 4. Variables and placeholders

Any string in `briefing`, `modes.tutorial`, `base` or `variants` may contain
`{{variable_name}}`. The runtime replaces it with the value for the run.
Unknown placeholders must never reach the player.

Declare every variable under `variables`:

```json
"challenge": {
  "source": "variant",
  "description": "The authentication challenge HQ sends."
}
```

`source` is documentation for the builder and the runtime:

| `source` | Meaning |
| --- | --- |
| `player` | Comes from the player's saved callsign. |
| `fixed` | Declared in `base.fixed_details` and identical every run. |
| `variant` | Comes from the selected variant: frozen in `drill.details`, generated from `live.fields`. |
| `derived` | Computed by the server from another value (for example the wrong board callsign). |

### Builder rules

- **Tutorial text must work in both DRILL and LIVE.** Use placeholders such as
  `{{challenge}}` and `{{patrol_grid}}`, not the frozen drill values. A tutorial
  that teaches one set of numbers breaks the moment LIVE generates new ones.
- **Only use generation types the server supports** in `live.fields`: `auth`,
  `grid`, `time`, `frequency`, `callsign`, `digit`, `weather`. Anything else
  (adjustment directions, grid corrections, code phrases) belongs in
  `fixed_details` for now.
- **One source of truth.** If a figure appears in the briefing and the run, put
  it in `variables` and reference the same key in both places.
- **Use uppercase for radio values**, including generated ones. The net speaks
  in words, not prose.
- Keep the player's own callsign as `{{player_callsign}}` everywhere. Never
  hard-code `ALPHA WUN WUN`.

Placeholder syntax is deliberately plain: `{{name}}`, lowercase snake_case,
no filters, no expressions.

---

## 5. Mission plan and checkpoints

`missionPlan` is the spine of the mission. It is what the operator, the debrief
and master mode all measure the run against.

```json
{
  "id": "authenticate",
  "instruction": "Answer AUTHENTICATE with I AUTHENTICATE and the paired reply word.",
  "checkpoint": true
}
```

| Key | Rule |
| --- | --- |
| `id` | Stable kebab-case. Used by validation, debrief and master mode. Do not renumber on edits. |
| `instruction` | One observable action. The player either did it or did not. |
| `checkpoint` | `true` when the step gates progress or is scored as a hard checkpoint. `false` for opening and flavour steps. |

Guidelines:

- Four to seven steps. More than seven means the mission is really two missions.
- Order them the way the transmissions happen.
- The first step is usually `false` (opening the net). The close is usually
  `true` because a premature reply after `OUT` is a real failure.
- Do not hide an instruction inside another step. One verb per step.
- Keep `instruction` free of figures that change per run; use the variable name
  in prose or a generic description.
- A failure at a `checkpoint` in master mode restarts the mission. A failure at
  a non-checkpoint costs score only.

Example shape for a readback mission:

| `id` | `checkpoint` |
| --- | --- |
| `check-in` | false |
| `copy-message` | true |
| `readback` | true |
| `accept-correction` | true |
| `close-net` | true |

---

## 6. Tutorial mode

Tutorial mode is a guided walkthrough of the same exchange, not a different,
easier mission. Every incoming message is explained before the player has to
answer it.

```json
{
  "radioMessage": "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, SEND YOUR LOCATION, OVER.",
  "expectedReply": "BRAVO TWO ONE, THIS IS {{player_callsign}}, MY LOCATION GRID {{patrol_grid}}, OVER.",
  "explanation": "A grid is spoken one digit at a time so the operator can write it down. Never read the grid as a single number.",
  "hint": "MY LOCATION GRID, then every digit as its own word."
}
```

### Step rules

- **One step per exchange.** Do not combine HQ's question and the player's
  answer into one step; the player needs to see the message, then the reply.
- **`radioMessage`** is what the player hears, or the situation that forces them
  to transmit. For the opening step, describe the silence: "The net is silent.
  You are the calling station." For interference, show the cut:
  "…GRID {{contact_grid}}, ADJ— (static swallows the last word)".
- **`expectedReply`** is the complete model answer, including the called station,
  `THIS IS`, the player callsign, the proword and the closing `OVER`/`OUT`.
  For a transmission that must not be answered, write "No reply. OUT closes the
  net." so the UI can show a clear end state.
- **`explanation`** says what the exchange is doing and why the reply has that
  shape. Name the prowords. Explain the consequence of the common mistake, not
  just the rule.
- **`hint`** is one line, shown while the player is answering. It is a cue, not
  the answer; keep it under about twelve words.
- **Use placeholders** so the tutorial matches the run the player is actually in.
  Tutorial and standard must share the same mission plan and figures.
- **End on silence.** The final step must teach that `OUT` is not answered and
  `OVER AND OUT` is never used.
- **Cover repeats.** If the mission has stutter or static, include a step where
  the correct reply is `SAY AGAIN, OVER.` This is the single most important
  habit a hazard mission teaches.

Do not write a tutorial that only lists definitions. The player should finish it
having spoken every transmission in the mission once.

---

## 7. Master mode

Master uses the same mission content as standard, with no coaching, under a
strict format contract:

```json
"master": {
  "enabled": true,
  "strictFormat": "CALLSIGN + PROWORD + READBACK",
  "restartOnFailure": true
}
```

The three rules, in order:

1. **CALLSIGN** — the transmission must open with the station being called, then
   `THIS IS`, then the player's callsign. A missing or reversed callsign is a
   format failure.
2. **PROWORD** — the action must be introduced by the correct proword:
   `RADIO CHECK`, `I AUTHENTICATE`, `I SPELL`, `MESSAGE`/`SEND`, `READ BACK`,
   `SAY AGAIN`, `I SAY AGAIN`, `CONTACT`, `REQUEST FIRE MISSION`, `ADJUST`.
   Plain English instead of the proword is a failure.
3. **READBACK** — every figure the operator issues must be read back before the
   player acts on it, and the player must accept a correction by reading the
   whole message again. Silence after `OUT` is part of the contract.

`restartOnFailure: true` means the first format failure restarts the mission.
The debrief must name the exact failing transmission and rule, not just say
"format error". Master is never the default mode; the player opts in.

Builder rules:

- Do not weaken the mission under master. Same plan, same checkpoints, same
  figures.
- Do not add master-only content. The rules live in the validator and the
  operator prompt, not in per-mission prose.
- Keep every `missionPlan.instruction` phrased as a single rule so the master
  validator can point at exactly one thing.
- A mission with a non-radio action (map plotting, for example) needs a clear
  proword for that action before it can support master.

---

## 8. Environment and sound

`environment` is what the player hears: the radio channel, the scene around
them, and the scene behind the operator's voice. It changes what the player
hears, never what the player says. The catalogue and the rules live in one
file, `public/soundscape.js`; the browser renders it (`public/effects.js`) and
the server validates it and tells the operator about it.

Start from a preset and change only what the mission needs:

```json
"environment": {
  "preset": "forest-patrol",
  "weather": "clear"
}
```

A heavier scene, every field optional:

```json
"environment": {
  "preset": ["weak-net", "artillery-zone"],
  "weather": "rain",
  "radio": { "strength": 2, "stutter": "heavy", "static": "heavy", "fading": true },
  "ambience": [{ "sound": "rain", "level": 0.8 }, { "sound": "fire", "level": 0.7 }],
  "events": [
    { "sound": "mortar", "rate": "occasional", "distance": "mid" },
    { "sound": "burst", "rate": "rare", "distance": "distant" }
  ]
}
```

Presets apply in the order listed, then the mission's own fields go on top. An
entry for a sound that a preset already placed replaces the preset's entry, so
`{ "sound": "gunfire", "rate": "rare" }` turns a preset's frequent gunfire down.

### The radio channel

Every mission gets an **analog channel** by default: a faint hiss, the odd
crackle, a squelch rush when the operator keys and a tail when he lets go, and
now and then a short drop-out in a transmission. Set `"analog": false` only
for a clean digital net.

| Key | Values | Default | Meaning |
| --- | --- | --- | --- |
| `radio.strength` | 1-5 | 5 | Readability. Lower is duller, quieter and hissier. |
| `radio.stutter` | `none` `light` `heavy` | `none` | Drop-outs beyond the analog default. `heavy` also breaks up the spoken words. |
| `radio.static` | `none` `light` `heavy` | `none` | Noise on the channel, louder while receiving. |
| `radio.fading` | boolean | false | Bad reception: the signal swells and sinks during a transmission. |
| `radio.analog` | boolean | true | The default channel character described above. |

`true` and `false` from older mission files still work: `true` means `heavy`.

### Ambience: continuous sounds

`ambience` is a list of sound names, or objects `{ "sound", "level", "on" }`.
`level` is 0 to 1 (default 0.6).

| Sound | What it is |
| --- | --- |
| `rain` | Steady rain. Also added by `"weather": "rain"`. |
| `heavy-rain` | A downpour. Added by `"weather": "storm"`. |
| `wind` | Gusting wind in trees. Added by `"weather": "wind"` and, softly, `"snow"`. |
| `fire` | A fire burning close by, with crackle. |
| `engine` | An idling vehicle engine. |
| `rotor` | A helicopter's rotor beat. |

### Events: sounds that recur

`events` is a list of sound names, or objects
`{ "sound", "rate", "distance", "level", "on" }`. Each one repeats at a random
interval: `rare` (about every 30-55 s), `occasional` (11-26 s, the default) or
`frequent` (4-10 s), or give exact seconds with `"every": [min, max]`.
`distance` is `near`, `mid` (default) or `distant`: farther is quieter, duller
and has more echo. Near blasts flash the screen.

| Sound | What it is |
| --- | --- |
| `gunfire` | One to three rifle shots. |
| `burst` | An automatic burst, five to eleven rounds. |
| `suppressed` | Suppressed shots: a muffled pop and the bolt cycling. |
| `artillery` | A shell landing. |
| `mortar` | A mortar round: incoming whistle when not distant, then the impact. |
| `explosion` | A large blast with debris. |
| `thunder` | Lightning and a rolling rumble. Added by `"weather": "storm"`. |

### Where a sound is heard: `on`

- `"local"` (default): around the player. Always audible.
- `"net"`: around the operator. Heard only through the radio, under his voice
  and only while he transmits. Use it for a far station that is in contact.

### Presets

| Preset | Gives you |
| --- | --- |
| `quiet` | The analog channel only. |
| `forest-patrol` | Wind in the trees. |
| `rain-patrol` | Rain, strength 4, light static. |
| `storm` | Heavy rain, gusting wind, thunder; strength 3, heavy static, light stutter. |
| `contact` | Rifle fire and automatic bursts at mid range. |
| `suppressed-raid` | Suppressed shots close by. |
| `artillery-zone` | Distant artillery and mid-range mortars. |
| `weak-net` | Strength 2, heavy stutter and static, fading. |
| `vehicle` | An idling engine. |
| `operator-under-fire` | Bursts and explosions on the operator's side, heard over the net. |

To add a sound, add it to `BEDS` or `EVENTS` in `public/soundscape.js` and give
it a builder in `public/effects.js` (`BED_BUILDERS` or `EVENT_PLAYERS`) and a
label in `public/i18n.js` (`sound.<id>`). A new preset needs only an entry in
`PRESETS`.

### Rules

- **Starter missions keep the default channel.** Add atmosphere that matches
  the prose (wind on a wooded ridge), never fire, events or a weak link.
- **Sound is atmosphere, not a prompt.** Never write a mission where the player
  must react to a gunshot or an explosion with anything but a radio
  transmission. The operator is told what both sides can hear and may mention
  it in role.
- **Match the setting.** `environment.weather` must match the weather phrase in
  `base.fixed_details.weather`; the audio and the prose must agree.
- **Give the player a way out.** Any mission with `stutter`, `static` or
  `fading` must teach `SAY AGAIN` in the briefing, in an example and in a
  tutorial step.
- **Do not stack everything.** `weak-net` plus `artillery-zone` plus rain and
  fire is the demonstration case (`missions/field-conditions.json`). Start new
  packs at strength 4 and add one effect at a time.
- **Listen before you ship.** The briefing's **Play sample** button plays nine
  seconds of the mission's sound: every event once and one received burst.
  `npm test` rejects unknown presets, sounds, rates and distances.

---

## 9. Voice presets

`voicePresets` lists the operator voices the player may choose for this mission.
List all four so the choice is consistent across the pack:

```json
"voicePresets": ["calm-male", "tense-female", "field-radio", "drill-instructor"]
```

| Preset | Manner | Best for |
| --- | --- | --- |
| `calm-male` | Steady, low, unhurried. | Starter missions and any mission where the player is already under pressure. |
| `tense-female` | Faster, clipped, audible effort. | Contact and casualty missions. |
| `field-radio` | Flat, slightly detached, heavy radio colour. | Later packs and long nets; the classic signaller. |
| `drill-instructor` | Loud, exacting, impatient. | Master mode practice and procedure drills. |

Rules:

- The preset changes delivery, never procedure. Every preset must say the same
  words.
- Do not add a preset per mission; the four are a shared vocabulary. New presets
  are added to the runtime and to every mission file together.
- The operator's `base.stations.ai.voice` remains the underlying TTS voice; the
  preset controls manner and is resolved by the server. A mission without a
  valid preset falls back to `calm-male`.

---

## 10. Runtime block: `base` and `variants`

The expanded schema is player-facing. The server still builds a run from the
legacy block, so both must describe the same mission.

### `base`

| Key | Purpose |
| --- | --- |
| `net` | Net name and channel. |
| `stations.player` | Default player callsign and role. The real callsign is layered in at run time. |
| `stations.ai` | Operator callsign, role, voice and personality. |
| `strictness` | Operator manner: `RECRUIT`, `OPERATOR`, `VETERAN`. |
| `terrain` | Scene detail used by the prompt. |
| `brief` | Legacy one-paragraph brief. Keep it consistent with `briefing.overview`. |
| `example_opening` | The model opening transmission. |
| `opening` | Operator behaviour script: who transmits first, what to send, what to accept, how to close. |
| `objectives` | What the player is trained on. Mirrors the mission plan. |
| `completion_criteria` | Machine-readable conditions for `complete=true`. |
| `common_errors` | What the operator watches for. Never listed to the player. |
| `ground_truth_template` | Everything the operator knows and must not contradict. |
| `player_intel_template` | The player's packet, shown in the in-mission Brief: grids, strengths, `authentication_pairs`. Keys named `note` or `radio_note` are not shown there; put instructions in the briefing instead. Label new keys in `public/i18n.js` (`intel.<key>`). |
| `fixed_details` | Values that never change: HQ grid, adjustment, weather. |

### `variants`

- `drill.details` — frozen values, identical every run. Used by the eval harness.
- `live.fields` — keys mapped to supported generation types. Every key used by
  a template must exist in one of the two variants or in `fixed_details`.
- Every variant needs `label` and `tagline`.

Keep `base.opening` exact about who reads back. In these missions the operator
is the receiving station for reports and grids, so the operator reads back;
the player must never be asked to read back their own position.

---

## 11. Worked example: `field-conditions.json`

The later-pack demo is built entirely from this workflow:

1. **Identity:** `field-conditions`, order 101, category `advanced`,
   difficulty `veteran`.
2. **Briefing:** the overview names rain, fire, bombs and a strength-2 radio,
   then walks the contact report → fire mission → adjust → close sequence.
   `expect` includes the `SAY AGAIN` rule. Examples show an opening, a contact
   report, a fire request, a cut transmission, an adjustment and the close.
3. **Variables:** `contact_grid`, `enemy_strength` and `patrol_grid` are
   generated per run; `adjust_direction` and `adjust_range` are fixed so the
   correction is stable and scoreable; `weather` is fixed to rain.
4. **Mission plan:** six steps, with checkpoints on the report, fire request,
   interference handling, adjustment and close.
5. **Tutorial:** six steps. Step four deliberately cuts the operator's
   transmission and teaches `SAY AGAIN, OVER.` as the answer.
6. **Master:** exact format, restart on failure.
7. **Environment:** rain, fire and bombs, strength 2, stutter and static on.
8. **Voice presets:** all four; `field-radio` and `tense-female` suit the scene.

To adapt it into a new mission, change the situation and the variables first,
then rewrite the plan and tutorial, then tune the environment last. Do not
change the procedure to fit the effects.

---

## 12. Theory library and mission pins

A **theory** is the reusable explanation behind a procedure: what it is, why it
matters, when to use it, how it is structured, its prowords, worked use cases,
pitfalls and related theories. A theory is authored once in `theories/<id>.json`
and then **pinned** to as many missions as it applies to. The mission file never
contains the explanation itself, only the ids:

```json
"theories": ["contact-report", "fire-mission", "grid-reference"]
```

- Every id must match a file at `theories/<id>.json`; the `id` inside the file is
  the same string as the filename without `.json`.
- The array order is author-chosen: it is the order the theories are shown to the
  player, usually before the mission's own briefing detail.
- Pin by what the mission actually makes the player do, not by its title. A
  mission may pin a theory it only touches briefly, and a theory may be pinned by
  many missions.
- A theory is a shared asset: editing `theories/fire-mission.json` updates every
  mission that pins `fire-mission`. To teach the same idea in another mission,
  add its id to that mission's array; never copy the theory into the mission.
- Unknown ids are skipped silently by the server, so a retired theory cannot take
  a mission offline. Still remove the pin when you delete the file.
- `theories` is optional and defaults to `[]`. A mission without pins behaves
  exactly as before.

### Theory file schema

One JSON object per file, all fields required:

```json
{
  "id": "fire-mission",
  "title": "Fire Mission",
  "family": "Fire Support",
  "summary": "One sentence: the procedure and the result it produces.",
  "whatItIs": "A paragraph explaining the procedure in plain language.",
  "whyItMatters": "A paragraph on the consequence of doing it wrong.",
  "whenToUse": [
    "The situation or trigger that calls for this procedure.",
    "Another situation where the same procedure applies."
  ],
  "structure": [
    "The observer identifies themselves and requests the mission.",
    "Fire direction reads the request back for confirmation.",
    "The observer corrects the fall of shot, then reports the target."
  ],
  "prowords": ["REQUEST FIRE MISSION", "ADJUST", "OVER", "OUT"],
  "useCases": [
    {
      "title": "Short name for the example",
      "situation": "What the observer sees and why they are transmitting.",
      "transmission": "The exact words sent on the net.",
      "outcome": "What the receiving station does and how the exchange ends."
    }
  ],
  "pitfalls": [
    "A specific mistake and why it costs the mission."
  ],
  "related": ["grid-reference", "contact-report"]
}
```

| Field | Type | Contents |
| --- | --- | --- |
| `id` | string | Lowercase kebab-case, identical to the filename without `.json`. Never change it after release; missions pin it. |
| `title` | string | Player-facing name of the procedure. |
| `family` | string | Group used to keep related procedures together, for example `Net Procedure`, `Reports` or `Fire Support`. |
| `summary` | string | One sentence shown on the theory card. |
| `whatItIs` | string | Plain-language definition of the procedure. |
| `whyItMatters` | string | What goes wrong when it is skipped or done badly. |
| `whenToUse` | array of strings | The triggers: what the player sees or hears that calls for this procedure. |
| `structure` | array of strings | The procedure in order, one phase per entry. |
| `prowords` | array of strings | Every proword the procedure uses, spelled exactly as it is spoken. |
| `useCases` | array of `{ title, situation, transmission, outcome }` | Three worked examples: the situation, the exact transmission, and what happens next. |
| `pitfalls` | array of strings | Common mistakes, each naming the cost. |
| `related` | array of strings | Ids of other theories the player should read next. |

Authoring rules:

- Write the theory for the procedure, not for one mission. No mission-specific
  callsigns, grids or weather; use generic stations or `{{placeholders}}`.
- Give at least three use cases, and make them different shapes of the same
  procedure (routine, urgent, correcting a mistake).
- `prowords` is the quick-reference list. The first time a proword appears, its
  job must be clear from `structure` or the use cases.
- Keep `related` to ids that exist. It is a reading list, not a dependency: a
  missing related id is skipped and the theory still renders.

---

## 13. Validation checklist

Run before committing:

- [ ] `id` equals the filename without `.json`.
- [ ] The file parses as JSON (no trailing commas, no comments).
- [ ] `briefing.overview`, `briefing.expect` and `briefing.radioExamples` are
      present and non-empty.
- [ ] Every example has `prompt`, `reply` and `explain`.
- [ ] Every tutorial step has `radioMessage`, `expectedReply`, `explanation`
      and `hint`.
- [ ] The tutorial's first step opens the net and its last step teaches silence
      after `OUT`.
- [ ] Every `{{placeholder}}` in the file has an entry in `variables` and a
      source that resolves in both variants.
- [ ] `missionPlan` has unique ids and boolean `checkpoint` values.
- [ ] Starter missions keep the default radio channel: no events, no fire,
      no stutter, static or fading.
- [ ] Any mission with `stutter`, `static` or `fading` teaches `SAY AGAIN`
      three times: briefing, example, tutorial.
- [ ] The briefing's **Play sample** sounds like the scene in the prose.
- [ ] `environment.weather` matches `base.fixed_details.weather`.
- [ ] `modes.master.strictFormat` is exactly
      `"CALLSIGN + PROWORD + READBACK"`.
- [ ] `voicePresets` contains all four shared presets.
- [ ] Every id in `theories` has a matching `theories/<id>.json`, and each theory
      has all schema fields from section 12.
- [ ] `base` and `variants` still build a run: every generated key is in
      `live.fields` with a supported type or in `fixed_details`.
- [ ] No `OVER AND OUT` appears in a model reply, and `OUT` is never answered.

`npm test` validates every mission's `environment` against the sound
catalogue. A structural check of the rest with Node. Run it from the project root in PowerShell; the
single-quoted here-string keeps the JavaScript quotes intact:

```powershell
@'
import fs from "node:fs";
const required = ["briefing","modes","variables","missionPlan","environment","voicePresets","base","variants"];
for (const file of fs.readdirSync("missions").filter(f => f.endsWith(".json"))) {
  const m = JSON.parse(fs.readFileSync("missions/" + file, "utf8"));
  const missing = required.filter(k => !(k in m));
  if (missing.length) throw new Error(file + ": missing " + missing.join(", "));
  if (m.id + ".json" !== file) throw new Error(file + ": id mismatch");
  if (!m.briefing.expect.length) throw new Error(file + ": empty expect list");
  if (!m.briefing.radioExamples.every(e => e.prompt && e.reply && e.explain))
    throw new Error(file + ": incomplete radio example");
  if (!m.modes.tutorial.steps.every(s => s.radioMessage && s.expectedReply && s.explanation && s.hint))
    throw new Error(file + ": incomplete tutorial step");
  if (m.modes.master.strictFormat !== "CALLSIGN + PROWORD + READBACK")
    throw new Error(file + ": wrong strictFormat");
  console.log("ok " + file);
}
'@ | node --input-type=module
```

---

## 14. Runtime support checklist

The content schema is ahead of the current server. For a mission to render and
run as authored, the runtime still needs to:

- expose `briefing`, `modes`, `variables`, `missionPlan`, `environment` and
  `voicePresets` from the mission API;
- interpolate `{{placeholders}}` in briefing and tutorial text with the same
  detail set used to build the run;
- pass `environment` to the audio/effects layer and `missionPlan` to the operator
  prompt and debrief;
- validate master-format failures and return the exact failing rule;
- resolve `voicePresets` to the TTS voices;
- register any new category (for example `advanced`) before the mission appears
  in the catalogue.

Until those land, the mission files are valid content but only the legacy
fields are consumed.
