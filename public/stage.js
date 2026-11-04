/**
 * Mission text mixes what is said on the net with notes about how it sounds:
 *
 *   "ALPHA WUN WUN, THIS IS BRAVO TWO ONE, SEND CONTACT REPORT, OVER. (static
 *    hisses over the first word)"
 *   "...FIRE MISSION, GRID TOO AIT, ADJ— (static swallows the last word)"
 *
 * The note is for the reader and the effects, never the voice. Shared by the
 * server (what to speak) and the browser (what to show).
 */

/** Split a line into what is said and the bracketed notes. */
export function splitStage(text) {
  const notes = [];
  const say = String(text ?? "")
    .replace(/\(([^)]*)\)/g, (_, note) => {
      if (note.trim()) notes.push(note.trim());
      return " ";
    })
    .replace(/\s{2,}/g, " ")
    .trim();
  return { say, note: notes.join(" ") };
}

/** The words to speak: no notes, and no word that was cut off mid-way ("ADJ—"). */
export function spokenText(text) {
  return splitStage(text)
    .say.replace(/[\s,]*[A-Za-z]*[—–]+\s*$/, "")
    .trim();
}

/**
 * True when a line is a transmission on the net (as opposed to narration such
 * as "Rain hammers the ground, and the net is silent"): it names its station
 * or closes with OVER or OUT. A line cut off mid-word is still a transmission.
 */
export function isTransmission(text) {
  const { say } = splitStage(text);
  return /\bTHIS IS\b/i.test(say) || /\b(OVER|OUT)\s*[.!]?\s*$/i.test(say);
}
