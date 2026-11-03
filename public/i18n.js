/**
 * Interface strings in English and Latvian.
 *
 * Only the interface is translated. Radio procedure (prowords, the NATO
 * alphabet, digit words) stays in English, as it does on a real NATO net, and
 * mission text comes from the mission files.
 */

const STRINGS = {
  en: {
    "app.online": "Online",
    "app.offline": "Offline",
    "app.back": "Back",
    "app.theme.dark": "Switch to dark theme",
    "app.theme.light": "Switch to light theme",
    "app.lang": "Latviešu valoda",
    "app.callsign": "Callsign",
    "app.edit": "Edit",

    "map.latvia": "Latvia",
    "map.loading": "Loading map",
    "map.zoomIn": "Zoom in",
    "map.zoomOut": "Zoom out",
    "map.hint.packs": "Tap a pack to open it",
    "map.hint.pack": "Tap the pack to spread it",
    "map.hint.missions": "Tap a mission to read its briefing",
    "map.sea.baltic": "Baltic Sea",
    "map.sea.gulf": "Gulf of Riga",
    "map.done": "Completed",

    "category.starter": "Starter missions",
    "category.advanced": "Field conditions",
    "legend.key": "Circle: checkpoint",
    "brief.back": "Map",
    "brief.mission": "Mission {n}",
    "brief.readMore": "Read the full briefing",
    "brief.expect": "What happens",
    "brief.examples": "How it sounds",
    "brief.moreExamples": "{n} more examples",
    "brief.theySay": "They say",
    "brief.youReply": "You reply",
    "brief.plan": "Mission plan",
    "brief.checkpoint": "Checkpoint",
    "brief.conditions": "Conditions",
    "brief.packetNote":
      "Grids, authentication pairs and figures are in the Brief panel once the net opens.",
    "brief.mode": "Mode",
    "brief.voice": "Operator voice",
    "brief.start": "Open the net",
    "brief.preparing": "Opening the net…",
    "brief.strict": "Strict format",
    "brief.strictRestart": "One format miss restarts the mission.",
    "brief.strictRecord": "Every format miss is recorded in the debrief.",

    "level.intro": "Intro",
    "level.operator": "Operator",
    "level.veteran": "Veteran",
    "mode.standard": "Standard",
    "mode.tutorial": "Tutorial",
    "mode.master": "Master",
    "mode.standard.desc": "Run the mission as briefed. No hints.",
    "mode.tutorial.desc":
      "{n} guided exchanges. Each message is explained before you answer.",
    "mode.master.desc": "Callsign, proword and readback must be exact. {rule}",
    "mode.unavailable": "Not available for this mission.",

    "voice.calm-male": "Calm male",
    "voice.tense-female": "Tense female",
    "voice.field-radio": "Field radio",
    "voice.drill-instructor": "Drill instructor",

    "env.around": "Around you",
    "env.overNet": "Over the net",
    "env.fading": "fading",
    "env.static.light": "light static",
    "env.static.heavy": "heavy static",
    "env.stutter.light": "occasional drop-outs",
    "env.stutter.heavy": "frequent drop-outs",
    "env.chip.fading": "Fading",
    "weather.clear": "Clear",
    "weather.rain": "Rain",
    "weather.storm": "Storm",
    "weather.wind": "Wind",
    "weather.snow": "Snow",
    "sound.rain": "Rain",
    "sound.heavy-rain": "Heavy rain",
    "sound.wind": "Wind",
    "sound.fire": "Fire",
    "sound.engine": "Engine",
    "sound.rotor": "Helicopter",
    "sound.gunfire": "Rifle fire",
    "sound.burst": "Automatic fire",
    "sound.suppressed": "Suppressed fire",
    "sound.artillery": "Artillery",
    "sound.mortar": "Mortar",
    "sound.explosion": "Explosions",
    "sound.thunder": "Thunder",
    "brief.sample": "Play sample",
    "brief.sampling": "Playing…",
    "radio.background": "Background sound",
    "env.weather": "Weather",
    "env.rain": "Rain, poor visibility",
    "env.clear": "Clear",
    "env.hazards": "Hazards",
    "env.radio": "Radio",
    "env.signal": "Signal {n}/5",
    "env.static": "static",
    "env.stutter": "drop-outs",
    "env.chip.rain": "Rain",
    "env.chip.static": "Static",
    "env.chip.stutter": "Drop-outs",
    "env.chip.signal": "Signal {n}/5",
    "env.hazard.fire": "Fire",
    "env.hazard.bombs": "Shelling",

    "packet.title": "Your packet",
    "packet.ifChallenged": "If challenged",
    "packet.reply": "Reply",

    "radio.netOpen": "Net open",
    "radio.tx": "Transmitting",
    "radio.rx": "Receiving",
    "radio.wait": "Waiting for operator",
    "radio.mic": "Requesting microphone",
    "radio.restart": "Restart required",
    "radio.hold": "Hold to talk",
    "radio.holdKey": "Hold the side key, or Space, while you speak",
    "radio.onNet": "On the net",
    "radio.silent": "The net is silent. You are the calling station: transmit first.",
    "radio.you": "You",
    "radio.brief": "Brief",
    "radio.closeBrief": "Close",
    "radio.type": "Type",
    "radio.typePlaceholder": "Type a transmission",
    "radio.send": "Send",
    "radio.debrief": "Debrief",
    "radio.end": "End",
    "radio.volume": "Volume",
    "radio.tooShort": "Too short. Hold the key while you speak.",
    "radio.captureFailed": "Audio capture failed.",
    "radio.noVoice": "Voice input is unavailable here. Use Type.",
    "radio.noReplySent": "No reply sent. The operator closes the net.",
    "radio.completeNoDebrief": "Mission complete. Open Brief for the debrief.",
    "radio.linkFailure": "Link failure. Check the connection and transmit again.",
    "radio.restarted": "Mission restarted. Strict format applies.",
    "radio.reopened": "Net reopened.",
    "radio.tutorialRead": "Read the guidance above, then answer.",
    "radio.instructions": "Mission instructions",

    "proto.overAndOut": "Never say OVER AND OUT. OUT already ends the exchange.",
    "proto.noClosing": "End every transmission with OVER or OUT.",
    "proto.digits": "Speak digits as words: WUN, TOO, TREE.",
    "proto.long": "{n} words is a long transmission. Keep it short.",

    "tut.step": "Step {n} of {total}",
    "tut.onNet": "On the net",
    "tut.why": "Why",
    "tut.model": "Say this",
    "tut.hint": "Hint",
    "tut.noKey": "You do not key the microphone on this step.",
    "tut.noReply": "Stay silent and let the operator close",
    "tut.after": "Your last reply",
    "tut.correct": "Correct",
    "tut.again": "Try again",
    "tut.expected": "Expected",
    "tut.complete": "Tutorial complete. Keep net discipline until the operator closes.",
    "tut.title": "Tutorial",

    "master.restart": "Restart required",
    "master.correction": "Format correction",
    "master.expected": "Expected",
    "master.said": "You said",
    "master.why": "Why",
    "master.defaultWhy": "The transmission did not match the strict format.",
    "master.restartBtn": "Restart mission",
    "master.judged": "Master runs are judged on the exact format: {format}.",

    "prow.ROGER": "received",
    "prow.WILCO": "will comply",
    "prow.OVER": "reply expected",
    "prow.OUT": "no reply expected",
    "prow.SAY AGAIN": "repeat",
    "prow.READ BACK": "repeat it to me",
    "prow.I SPELL": "letters follow",
    "prow.FIGURES": "numbers follow",
    "prow.title": "Prowords",

    "modal.close": "Close",
    "modal.cancel": "Cancel",
    "modal.save": "Save",
    "modal.stay": "Stay",
    "modal.end": "End mission",
    "modal.back": "Back",
    "modal.endTitle": "End this mission?",
    "modal.endBody":
      "You leave the net and return to the map. Progress in this run is lost.",
    "modal.micTitle": "Microphone blocked",
    "modal.micBody":
      "The browser refused the microphone. Allow it for this site in your browser settings, or type your transmissions instead.",
    "modal.typeInstead": "Type instead",
    "modal.openFailed": "The net could not open",
    "modal.callsignTitle": "Your callsign",
    "modal.callsignHint":
      "Type letters, digits or NATO words. JR becomes JULIETT ROMEO. Saved on this device for every mission.",
    "modal.callsignEmpty": "Enter a callsign.",
    "modal.callsignMax": "Six words at most.",
    "modal.callsignUnread": '"{token}" is not a letter, digit or NATO word.',
    "debrief.title": "After action",
    "debrief.none": "No debrief yet. It appears here when the operator closes the net.",
    "debrief.mistakes": "Exact mistakes",
    "debrief.lastCheck": "Last format check",
    "debrief.missions": "Map",
    "debrief.again": "Run again",
    "debrief.closed": "Mission closed.",

    "fatal.title": "The app could not start.",
    "fatal.map": "The map could not start.",
    "fatal.reload": "Reload",
    "fatal.list": "The mission list could not be loaded.",
  },

  lv: {
    "app.online": "Tiešsaistē",
    "app.offline": "Bezsaistē",
    "app.back": "Atpakaļ",
    "app.theme.dark": "Pārslēgt uz tumšo režīmu",
    "app.theme.light": "Pārslēgt uz gaišo režīmu",
    "app.lang": "English",
    "app.callsign": "Izsaukuma signāls",
    "app.edit": "Mainīt",

    "map.latvia": "Latvija",
    "map.loading": "Ielādē karti",
    "map.zoomIn": "Tuvināt",
    "map.zoomOut": "Tālināt",
    "map.hint.packs": "Pieskaries paketei, lai to atvērtu",
    "map.hint.pack": "Pieskaries paketei, lai to izvērstu",
    "map.hint.missions": "Pieskaries misijai, lai atvērtu instruktāžu",
    "map.sea.baltic": "Baltijas jūra",
    "map.sea.gulf": "Rīgas līcis",
    "map.done": "Pabeigta",

    "category.starter": "Sākuma misijas",
    "category.advanced": "Lauka apstākļi",
    "legend.key": "Aplis: kontrolpunkts",
    "brief.back": "Karte",
    "brief.mission": "Misija {n}",
    "brief.readMore": "Lasīt visu instruktāžu",
    "brief.expect": "Kas notiks",
    "brief.examples": "Kā tas skan",
    "brief.moreExamples": "Vēl {n} piemēri",
    "brief.theySay": "Viņi saka",
    "brief.youReply": "Tu atbildi",
    "brief.plan": "Misijas plāns",
    "brief.checkpoint": "Kontrolpunkts",
    "brief.conditions": "Apstākļi",
    "brief.packetNote":
      "Koordinātes, autentifikācijas pāri un skaitļi būs paneļa Instruktāža sadaļā, kad tīkls atvērts.",
    "brief.mode": "Režīms",
    "brief.voice": "Operatora balss",
    "brief.start": "Atvērt tīklu",
    "brief.preparing": "Atver tīklu…",
    "brief.strict": "Stingrs formāts",
    "brief.strictRestart": "Viena formāta kļūda misiju sāk no jauna.",
    "brief.strictRecord": "Katra formāta kļūda tiek ierakstīta pārskatā.",

    "level.intro": "Ievads",
    "level.operator": "Operators",
    "level.veteran": "Veterāns",
    "mode.standard": "Standarta",
    "mode.tutorial": "Apmācība",
    "mode.master": "Meistars",
    "mode.standard.desc": "Izpildi misiju kā instruēts. Bez padomiem.",
    "mode.tutorial.desc": "{n} vadītas apmaiņas. Katru ziņu izskaidro, pirms tu atbildi.",
    "mode.master.desc":
      "Izsaukuma signālam, procedūras vārdam un atkārtojumam jābūt precīziem. {rule}",
    "mode.unavailable": "Šai misijai nav pieejams.",

    "voice.calm-male": "Mierīgs vīrietis",
    "voice.tense-female": "Saspringta sieviete",
    "voice.field-radio": "Lauka radio",
    "voice.drill-instructor": "Ierindas instruktors",

    "env.around": "Ap tevi",
    "env.overNet": "Caur radio",
    "env.fading": "signāls zūd",
    "env.static.light": "viegli traucējumi",
    "env.static.heavy": "spēcīgi traucējumi",
    "env.stutter.light": "reti pārtraukumi",
    "env.stutter.heavy": "bieži pārtraukumi",
    "env.chip.fading": "Signāls zūd",
    "weather.clear": "Skaidrs",
    "weather.rain": "Lietus",
    "weather.storm": "Vētra",
    "weather.wind": "Vējš",
    "weather.snow": "Sniegs",
    "sound.rain": "Lietus",
    "sound.heavy-rain": "Lietusgāze",
    "sound.wind": "Vējš",
    "sound.fire": "Uguns",
    "sound.engine": "Dzinējs",
    "sound.rotor": "Helikopters",
    "sound.gunfire": "Šautenes šāvieni",
    "sound.burst": "Automātiskā uguns",
    "sound.suppressed": "Klusināti šāvieni",
    "sound.artillery": "Artilērija",
    "sound.mortar": "Mīnmetējs",
    "sound.explosion": "Sprādzieni",
    "sound.thunder": "Pērkons",
    "brief.sample": "Atskaņot paraugu",
    "brief.sampling": "Atskaņo…",
    "radio.background": "Fona skaņa",
    "env.weather": "Laikapstākļi",
    "env.rain": "Lietus, slikta redzamība",
    "env.clear": "Skaidrs",
    "env.hazards": "Apdraudējumi",
    "env.radio": "Radio",
    "env.signal": "Signāls {n}/5",
    "env.static": "traucējumi",
    "env.stutter": "pārtraukumi",
    "env.chip.rain": "Lietus",
    "env.chip.static": "Traucējumi",
    "env.chip.stutter": "Pārtraukumi",
    "env.chip.signal": "Signāls {n}/5",
    "env.hazard.fire": "Uguns",
    "env.hazard.bombs": "Apšaude",

    "packet.title": "Tavi dati",
    "packet.ifChallenged": "Ja pieprasa",
    "packet.reply": "Atbilde",

    "radio.netOpen": "Tīkls atvērts",
    "radio.tx": "Raida",
    "radio.rx": "Uztver",
    "radio.wait": "Gaida operatoru",
    "radio.mic": "Pieprasa mikrofonu",
    "radio.restart": "Jāsāk no jauna",
    "radio.hold": "Turi, lai runātu",
    "radio.holdKey": "Runājot turi sānu taustiņu vai atstarpi",
    "radio.onNet": "Tīklā",
    "radio.silent": "Tīkls klusē. Tu esi izsaucošā stacija: raidi pirmais.",
    "radio.you": "Tu",
    "radio.brief": "Instruktāža",
    "radio.closeBrief": "Aizvērt",
    "radio.type": "Rakstīt",
    "radio.typePlaceholder": "Ieraksti pārraidi",
    "radio.send": "Sūtīt",
    "radio.debrief": "Pārskats",
    "radio.end": "Beigt",
    "radio.volume": "Skaļums",
    "radio.tooShort": "Par īsu. Turi taustiņu, kamēr runā.",
    "radio.captureFailed": "Neizdevās ierakstīt skaņu.",
    "radio.noVoice": "Balss ievade šeit nav pieejama. Izmanto Rakstīt.",
    "radio.noReplySent": "Atbilde netika sūtīta. Operators aizver tīklu.",
    "radio.completeNoDebrief":
      "Misija pabeigta. Atver Instruktāžu, lai redzētu pārskatu.",
    "radio.linkFailure": "Savienojuma kļūda. Pārbaudi savienojumu un raidi vēlreiz.",
    "radio.restarted": "Misija sākta no jauna. Spēkā stingrs formāts.",
    "radio.reopened": "Tīkls atvērts no jauna.",
    "radio.tutorialRead": "Izlasi norādes augstāk, tad atbildi.",
    "radio.instructions": "Misijas norādes",

    "proto.overAndOut": "Nekad nesaki OVER AND OUT. OUT jau beidz apmaiņu.",
    "proto.noClosing": "Katru pārraidi beidz ar OVER vai OUT.",
    "proto.digits": "Ciparus izrunā vārdiem: WUN, TOO, TREE.",
    "proto.long": "{n} vārdi ir gara pārraide. Runā īsāk.",

    "tut.step": "Solis {n} no {total}",
    "tut.onNet": "Tīklā",
    "tut.why": "Kāpēc",
    "tut.model": "Saki šo",
    "tut.hint": "Padoms",
    "tut.noKey": "Šajā solī mikrofonu neieslēdz.",
    "tut.noReply": "Klusē un ļauj operatoram aizvērt tīklu",
    "tut.after": "Tava pēdējā atbilde",
    "tut.correct": "Pareizi",
    "tut.again": "Mēģini vēlreiz",
    "tut.expected": "Gaidīts",
    "tut.complete":
      "Apmācība pabeigta. Ievēro tīkla disciplīnu, līdz operators to aizver.",
    "tut.title": "Apmācība",

    "master.restart": "Jāsāk no jauna",
    "master.correction": "Formāta labojums",
    "master.expected": "Gaidīts",
    "master.said": "Tu teici",
    "master.why": "Kāpēc",
    "master.defaultWhy": "Pārraide neatbilda stingrajam formātam.",
    "master.restartBtn": "Sākt misiju no jauna",
    "master.judged": "Meistara režīmā vērtē precīzu formātu: {format}.",

    "prow.ROGER": "saņemts",
    "prow.WILCO": "izpildīšu",
    "prow.OVER": "gaidu atbildi",
    "prow.OUT": "atbilde nav vajadzīga",
    "prow.SAY AGAIN": "atkārto",
    "prow.READ BACK": "atkārto man",
    "prow.I SPELL": "sekos burti",
    "prow.FIGURES": "sekos cipari",
    "prow.title": "Procedūras vārdi",

    "modal.close": "Aizvērt",
    "modal.cancel": "Atcelt",
    "modal.save": "Saglabāt",
    "modal.stay": "Palikt",
    "modal.end": "Beigt misiju",
    "modal.back": "Atpakaļ",
    "modal.endTitle": "Beigt šo misiju?",
    "modal.endBody": "Tu pamet tīklu un atgriezies kartē. Šī mēģinājuma progress zudīs.",
    "modal.micTitle": "Mikrofons bloķēts",
    "modal.micBody":
      "Pārlūks atteica piekļuvi mikrofonam. Atļauj to šai vietnei pārlūka iestatījumos vai raksti pārraides.",
    "modal.typeInstead": "Rakstīt",
    "modal.openFailed": "Tīklu neizdevās atvērt",
    "modal.callsignTitle": "Tavs izsaukuma signāls",
    "modal.callsignHint":
      "Raksti burtus, ciparus vai NATO vārdus. JR kļūst par JULIETT ROMEO. Saglabājas šajā ierīcē visām misijām.",
    "modal.callsignEmpty": "Ievadi izsaukuma signālu.",
    "modal.callsignMax": "Ne vairāk kā seši vārdi.",
    "modal.callsignUnread": '"{token}" nav burts, cipars vai NATO vārds.',
    "debrief.title": "Pēcdarbības pārskats",
    "debrief.none": "Pārskata vēl nav. Tas parādīsies, kad operators aizvērs tīklu.",
    "debrief.mistakes": "Precīzas kļūdas",
    "debrief.lastCheck": "Pēdējā formāta pārbaude",
    "debrief.missions": "Karte",
    "debrief.again": "Atkārtot",
    "debrief.closed": "Misija slēgta.",

    "fatal.title": "Lietotni neizdevās palaist.",
    "fatal.map": "Karti neizdevās palaist.",
    "fatal.reload": "Pārlādēt",
    "fatal.list": "Misiju sarakstu neizdevās ielādēt.",
  },
};

const LANGS = Object.keys(STRINGS);
let lang = readLang();

function readLang() {
  try {
    const saved = localStorage.getItem("pb-lang");
    if (LANGS.includes(saved)) return saved;
  } catch {
    /* storage may be blocked */
  }
  return /^lv\b/i.test(navigator.language || "") ? "lv" : "en";
}

export function getLang() {
  return lang;
}

export function setLang(next) {
  if (!LANGS.includes(next)) return;
  lang = next;
  try {
    localStorage.setItem("pb-lang", next);
  } catch {
    /* storage may be blocked */
  }
  document.documentElement.lang = next;
  applyStatic();
}

/** Look up a string and fill {placeholders}. Falls back to English, then the key. */
export function t(key, vars = {}) {
  const raw = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, name) =>
    vars[name] !== undefined ? String(vars[name]) : "",
  );
}

/** Fill every [data-i18n] element, and [data-i18n-label] aria-labels, in the page. */
export function applyStatic(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]"))
    el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-label]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nLabel));
  }
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder));
  }
}

document.documentElement.lang = lang;
