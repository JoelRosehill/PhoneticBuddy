import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "node:fs";

const tts = new MsEdgeTTS();
await tts.setMetadata(
  "en-US-GuyNeural",
  OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
);

const started = Date.now();
const chunks = [];
const stream = tts.toStream("BRAVO TWO ONE, THIS IS ALPHA ONE ONE, RADIO CHECK, OVER.");
for await (const chunk of stream.audioStream) chunks.push(chunk);
const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
fs.writeFileSync("outputs/tts-test.mp3", buf);
console.log("bytes", buf.length, "ms", Date.now() - started);
tts.close();
