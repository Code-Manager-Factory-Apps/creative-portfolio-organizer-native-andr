/** Original, self-contained demo media (SVG art, verse, and synthesized WAV audio). */

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;
}

export const SALT_MARSH_ART_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img" aria-label="Salt Marsh at Low Tide">
  <rect width="800" height="600" fill="#efe8da"/>
  <rect y="0" width="800" height="270" fill="#dce1dc"/>
  <circle cx="620" cy="145" r="54" fill="#d99b66" opacity="0.88"/>
  <path d="M0 265 Q200 235 420 268 T800 250 L800 420 L0 420 Z" fill="#9ea89e"/>
  <path d="M0 340 Q240 315 510 355 T800 330 L800 600 L0 600 Z" fill="#6f7b6e"/>
  <path d="M0 435 C180 410 340 475 560 440 C680 420 740 445 800 435 L800 600 L0 600 Z" fill="#464d44"/>
  <path d="M120 420 L132 300 M155 420 L150 285 M178 425 L190 312" stroke="#2c312b" stroke-width="3" stroke-linecap="round"/>
</svg>
`);

export const KILN_STUDY_ART_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img" aria-label="Kiln Study IV">
  <rect width="800" height="600" fill="#f3ede1"/>
  <rect x="90" y="70" width="620" height="460" fill="#e5dccb"/>
  <ellipse cx="445" cy="465" rx="145" ry="26" fill="#bfb39e"/>
  <path d="M315 450 C295 360 320 240 355 190 L445 190 C480 240 505 360 485 450 Z" fill="#a84f38"/>
  <ellipse cx="400" cy="190" rx="45" ry="12" fill="#7c3523"/>
  <path d="M340 265 Q400 282 460 265" fill="none" stroke="#f3ede1" stroke-width="4" opacity="0.7"/>
</svg>
`);

export const RAIN_POEM_TEXT = `The zinc roof keeps a loose ledger
of every cloud that crosses the ridge—
first a single copper coin,
then a steady arithmetic of dusk.

Inside, the kettle answers in a lower key.
I leave the window unlatched a finger's width
so cedar smoke and wet gravel
can trade places across the sill.

Nothing in the notebook asks for haste;
even the ink dries slower in November.`;

export const DESK_POEM_TEXT = `Two brass paperweights, one chipped mug,
three pencils sharpened to different intentions,
and a folded map whose creases
have forgotten the road they were meant to guard.

By noon the square of sunlight moves
from the dictionary to the floorboards,
measuring the morning without once
asking what was finished.`;

/** Generates a 3-second 16-bit mono PCM WAV data URI with a warm pentatonic chord. */
export function createOriginalAudioDataUrl(): string {
  const sampleRate = 22050;
  const durationSeconds = 3;
  const numSamples = sampleRate * durationSeconds;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  // Gentle warm frequencies (D4, F#4, A4, E5) with smooth envelope
  const freqs = [293.66, 369.99, 440.0, 659.25];
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.15);
    const release = Math.min(1, (durationSeconds - t) / 0.6);
    const env = attack * release * 0.25;
    let sample = 0;
    for (let f = 0; f < freqs.length; f += 1) {
      const onset = f * 0.35;
      if (t >= onset) {
        const localEnv = Math.exp(-(t - onset) * 0.85);
        sample += Math.sin(2 * Math.PI * freqs[f] * t) * localEnv;
      }
    }
    const clamped = Math.max(-1, Math.min(1, (sample / freqs.length) * env * 2.2));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(bytes).toString("base64");
  return `data:audio/wav;base64,${base64}`;
}
