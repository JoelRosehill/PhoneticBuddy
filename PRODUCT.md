# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Military trainees and reservists (for example Latvian National Guard members and
conscripts) who must use real NATO voice procedure in service. They practise on
their own phone, usually indoors and somewhere quiet, with time to read a
briefing before they key the mic.

## Product Purpose

A web page that behaves like a tactical radio. The trainee keys push-to-talk,
speaks a real voice-procedure transmission, and an AI operator on the other end
answers in character through the same radio. Success is a trainee who arrives at
real training already knowing the prowords, the NATO alphabet, digit words, the
shape of an exchange and how to read back.

## Positioning

Not a flashcard or quiz app: the trainee practises on a live net against an
operator that holds hidden mission state, answers only in procedure, and
corrects them in role. Missions are placed on a real map of Latvia.

## Operating Context

- Phone first (iPhone Safari is a target), held in the hand, mostly indoors.
- Flow: map of Latvia → mission pack → mission briefing → choose mode
  (STANDARD, TUTORIAL, MASTER) → radio screen with push-to-talk → debrief.
- Typed transmissions are a fallback when the microphone is refused.
- The in-mission instructions panel stays open while transmitting.

## Capabilities and Constraints

- No build step: plain HTML, CSS and ES modules served by Express.
- Browser-side radio audio effects (bandpass, static, squelch) and field
  conditions (rain, fire, explosions, weak signal, stutter).
- Operator voice presets and a player-chosen callsign spoken as NATO words.
- Languages: the UI must support English and Latvian. The operator AI must
  understand radio messages spoken in either language. Radio procedure itself
  (prowords, NATO alphabet, digit words) stays in English, as on a real NATO net.
  Open: the speech model in use (`ggml-base.en`) is English-only, so Latvian
  speech needs a multilingual model.

## Brand Commitments

- Name: PhoneticBuddy.
- The map of Latvia is the home screen and the main navigation.
- Military, tactical tone: it should feel like a radio net, not a cute
  language-learning app.

## Evidence on Hand

- Four missions in `missions/` (three starter missions at Riga, one field
  conditions mission at Jēkabpils).
- Map geometry generated from Natural Earth in `public/geo/baltics.json`.
- No testimonials, unit endorsements or usage numbers exist; do not invent them.

## Product Principles

1. Procedure is the product: every screen teaches or exercises real voice
   procedure, nothing decorative competes with it.
2. The radio must feel like a radio: the push-to-talk moment is physical and
   unmistakable.
3. Never leave a trainee guessing what to say next: briefing, tutorial and the
   in-mission panel always show the expected shape.
4. Respect the trainee's time: short sessions on a phone, fast to start again.

## Accessibility & Inclusion

Bilingual (EN/LV) interface. Typed input as an alternative to speech.
