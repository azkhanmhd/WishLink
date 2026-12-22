import fs from 'node:fs';
import path from 'node:path';

const SAMPLE_RATE = 22050;
const DURATION_SEC = 8;
const NUM_SAMPLES = SAMPLE_RATE * DURATION_SEC;

function encodeWav(samples) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples.length * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * 2, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

function synthLoop(chordFreqs, tempoBpm, style) {
  const samples = new Float32Array(NUM_SAMPLES);
  const beatSec = 60 / tempoBpm;
  const barSec = beatSec * 4;

  for (let i = 0; i < NUM_SAMPLES; i++) {
    const t = i / SAMPLE_RATE;
    const chordIdx = Math.floor(t / barSec) % chordFreqs.length;
    const chord = chordFreqs[chordIdx];
    const beatPos = (t % beatSec) / beatSec;
    const barPos = (t % barSec) / barSec;

    let val = 0;

    if (style === 'lofi') {
      // Warm Rhodes-like sine + soft 2nd harmonic + gentle vinyl crackle
      const env = Math.exp(-barPos * 2.2) * 0.6 + 0.4;
      for (const f of chord) {
        val += (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * 0.14 * env;
      }
      // Soft kick on beat 0 & 2
      if (beatPos < 0.15) {
        val += Math.sin(2 * Math.PI * (90 - beatPos * 300) * beatPos) * Math.exp(-beatPos * 20) * 0.25;
      }
    } else if (style === 'hyperpop') {
      // Bright sparkly arpeggio
      const step = Math.floor(t / (beatSec / 2)) % chord.length;
      const arpFreq = chord[step] * 2;
      const stepPos = (t % (beatSec / 2)) / (beatSec / 2);
      const env = Math.exp(-stepPos * 4.5);
      // Soft triangle + square blend
      const tri = 2 * Math.abs(2 * ((t * arpFreq) % 1) - 1) - 1;
      val += tri * 0.22 * env;
      for (const f of chord) {
        val += Math.sin(2 * Math.PI * (f / 2) * t) * 0.1;
      }
    } else if (style === 'synthwave') {
      // Warm analog bass pulse + lush pad
      const bassFreq = chord[0] / 2;
      const pulseEnv = Math.exp(-((t % (beatSec / 2)) / (beatSec / 2)) * 3.5);
      const saw = 2 * ((t * bassFreq) % 1) - 1;
      val += saw * 0.16 * pulseEnv;
      for (const f of chord) {
        val += Math.sin(2 * Math.PI * f * t) * 0.12;
      }
    } else if (style === 'piano') {
      // Gentle broken-chord soft piano
      const noteIdx = Math.floor(t / (beatSec / 2)) % chord.length;
      const noteFreq = chord[noteIdx];
      const notePos = (t % (beatSec / 2)) / (beatSec / 2);
      const env = Math.exp(-notePos * 2.8);
      val += (Math.sin(2 * Math.PI * noteFreq * t) + 0.18 * Math.sin(4 * Math.PI * noteFreq * t)) * 0.28 * env;
    }

    // Smooth fade in/out at loop boundaries (50ms) to prevent clicks
    const fadeSamples = Math.floor(SAMPLE_RATE * 0.05);
    if (i < fadeSamples) val *= i / fadeSamples;
    if (i > NUM_SAMPLES - fadeSamples) val *= (NUM_SAMPLES - i) / fadeSamples;

    samples[i] = val;
  }

  return encodeWav(samples);
}

function makeOgSvg({ title, subtitle, gradA, gradB, accent }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d0e14"/>
      <stop offset="50%" stop-color="${gradA}"/>
      <stop offset="100%" stop-color="${gradB}"/>
    </linearGradient>
    <linearGradient id="pill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ff4d8d"/>
      <stop offset="50%" stop-color="#a855f7"/>
      <stop offset="100%" stop-color="#fb923c"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="960" cy="140" r="220" fill="${accent}" opacity="0.16"/>
  <circle cx="220" cy="520" r="260" fill="#a855f7" opacity="0.14"/>
  <rect x="110" y="95" width="980" height="440" rx="36" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>
  <rect x="160" y="148" width="210" height="46" rx="23" fill="url(#pill)"/>
  <text x="265" y="178" text-anchor="middle" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">WishLink 🎂</text>
  <text x="160" y="295" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="64" font-weight="800">${title}</text>
  <text x="160" y="365" fill="rgba(255,255,255,0.78)" font-family="system-ui, -apple-system, sans-serif" font-size="32" font-weight="500">${subtitle}</text>
  <text x="160" y="475" fill="${accent}" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="700">Tap to unwrap your birthday surprise 🎁</text>
</svg>`;
}

const audioDir = path.resolve('public/audio');
const ogDir = path.resolve('public/og');
fs.mkdirSync(audioDir, { recursive: true });
fs.mkdirSync(ogDir, { recursive: true });

const loops = [
  {
    file: 'polaroid-lofi.wav',
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 349.23], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
    ],
    bpm: 120,
    style: 'lofi',
  },
  {
    file: 'y2k-hyperpop.wav',
    chords: [
      [293.66, 369.99, 440.0, 554.37], // Dmaj7
      [329.63, 415.3, 493.88, 622.25], // Emaj7
      [246.94, 293.66, 369.99, 440.0], // Bm7
      [277.18, 329.63, 415.3, 493.88], // C#m7
    ],
    bpm: 120,
    style: 'hyperpop',
  },
  {
    file: 'neon-synthwave.wav',
    chords: [
      [220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63], // F
      [261.63, 329.63, 392.0], // C
      [196.0, 246.94, 293.66], // G
    ],
    bpm: 120,
    style: 'synthwave',
  },
  {
    file: 'cinema-piano.wav',
    chords: [
      [261.63, 329.63, 392.0, 523.25],
      [196.0, 246.94, 293.66, 392.0],
      [220.0, 261.63, 329.63, 440.0],
      [174.61, 220.0, 261.63, 349.23],
    ],
    bpm: 120,
    style: 'piano',
  },
];

for (const loop of loops) {
  const wav = synthLoop(loop.chords, loop.bpm, loop.style);
  fs.writeFileSync(path.join(audioDir, loop.file), wav);
  console.log(`Generated ${loop.file} (${(wav.length / 1024).toFixed(1)} KB)`);
}

const ogCards = [
  {
    file: 'polaroid.svg',
    title: 'Romantic Polaroid',
    subtitle: 'Warm memories & chill lofi birthday vibes',
    gradA: '#2a1228',
    gradB: '#161124',
    accent: '#ff6b9d',
  },
  {
    file: 'y2k.svg',
    title: 'Retro Y2K Scrapbook',
    subtitle: 'Glossy frames & upbeat hyperpop energy',
    gradA: '#221238',
    gradB: '#12182b',
    accent: '#c084fc',
  },
  {
    file: 'neon.svg',
    title: 'Midnight Neon',
    subtitle: 'Electric night glow & synthwave celebration',
    gradA: '#2e1026',
    gradB: '#0f172a',
    accent: '#fb7185',
  },
  {
    file: 'cinema.svg',
    title: 'Cinema Story',
    subtitle: 'Widescreen birthday moments & soft piano',
    gradA: '#281712',
    gradB: '#14121d',
    accent: '#fb923c',
  },
];

for (const card of ogCards) {
  fs.writeFileSync(path.join(ogDir, card.file), makeOgSvg(card));
  console.log(`Generated ${card.file}`);
}
