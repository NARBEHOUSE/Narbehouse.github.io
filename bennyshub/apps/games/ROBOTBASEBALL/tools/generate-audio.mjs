/**
 * ROBOTBASEBALL — original procedural baseball sounds.
 * Run: node tools/generate-audio.mjs
 * Synthesized offline into plain PCM WAV files: no recordings, samples or network access.
 * The menu blips, crowd beds and fanfares are Robot Football's own files (copied, not generated).
 * Seeded: append new sounds at the end so every existing file stays byte-identical.
 * Cues heard on every pitch stay short, soft and under 2.5 kHz.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/audio');
const RATE = 22050, TAU = Math.PI * 2;
let seed = 0x5EBA5EBA;
function random() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }
const noise = () => random() * 2 - 1;
const env = (t, d, a = .004, r = .08) => Math.min(1, Math.max(0, t / a)) * Math.min(1, Math.max(0, (d - t) / r));
function make(duration) { return new Float32Array(Math.ceil(duration * RATE)); }
function add(sound, start, duration, sample, gain = 1) {
  const begin = Math.floor(start * RATE), end = Math.min(sound.length, Math.ceil((start + duration) * RATE));
  for (let i = Math.max(0, begin); i < end; i++) sound[i] += sample((i - begin) / RATE) * gain;
}
function lowPass(cutoff) { const k = 1 - Math.exp(-TAU * cutoff / RATE); let last = 0; return v => { last += (v - last) * k; return last; }; }
function highPass(cutoff) { const lp = lowPass(cutoff); return v => v - lp(v); }
async function save(name, sound, peak = .78) {
  let max = 0; for (const v of sound) max = Math.max(max, Math.abs(v));
  const gain = max ? peak / max : 1, bytes = sound.length * 2, buffer = Buffer.alloc(44 + bytes);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + bytes, 4); buffer.write('WAVE', 8); buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(bytes, 40);
  for (let i = 0; i < sound.length; i++) buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sound[i] * gain)) * 32767), 44 + i * 2);
  await writeFile(path.join(out, name + '.wav'), buffer);
}
const tone = (freq, d, shape = 'sine', a = .005, r = .06) => t => {
  const p = (t * freq) % 1, w = shape === 'square' ? (p < .5 ? 1 : -1) * .5 : shape === 'tri' ? (4 * Math.abs(p - .5) - 1) : Math.sin(TAU * freq * t);
  return w * env(t, d, a, r);
};

await mkdir(out, { recursive: true });

// Bat crack: a sharp woody click with a short resonant body (rare, so a little brighter).
{ const s = make(.42), hp = highPass(700), lp = lowPass(3200);
  add(s, 0, .4, t => lp(hp(noise())) * Math.exp(-t * 38) * 1.4);
  for (const [f, g] of [[612, .55], [1180, .35], [1730, .2]]) add(s, 0, .4, t => Math.sin(TAU * f * t) * Math.exp(-t * 16) * g);
  add(s, 0, .06, t => Math.sin(TAU * 95 * t) * Math.exp(-t * 60) * .6);
  await save('crack', s, .82); }
// Mitt pop: low leather thump, short and soft (plays on most pitches).
{ const s = make(.2), lp = lowPass(900);
  add(s, 0, .2, t => (lp(noise()) * .9 + Math.sin(TAU * 140 * t) * .7) * Math.exp(-t * 32));
  await save('mitt', s, .6); }
// Swing whoosh: band-passed air sweeping down.
{ const s = make(.34), lp = lowPass(1600), hp = highPass(300);
  add(s, 0, .34, t => hp(lp(noise())) * Math.sin(Math.PI * Math.min(1, t / .34)) ** 2);
  await save('whoosh', s, .5); }
// Bunt: a dull wooden tap.
{ const s = make(.16), lp = lowPass(1400);
  add(s, 0, .16, t => (lp(noise()) * .6 + Math.sin(TAU * 420 * t) * .5) * Math.exp(-t * 40));
  await save('bunt', s, .55); }
// Slide: a dirt scrape.
{ const s = make(.55), lp = lowPass(1100), hp = highPass(160);
  add(s, 0, .55, t => hp(lp(noise())) * env(t, .55, .03, .25) * (.7 + .3 * Math.sin(TAU * 13 * t)));
  await save('slide', s, .5); }
// Charge ladder: Benny's Baseball's rising beeps C5, E5, G5, C6 (soft triangle tones).
for (const [name, f] of [['tier1', 523.25], ['tier2', 659.25], ['tier3', 783.99], ['tier4', 1046.5]]) {
  const s = make(.16); add(s, 0, .16, tone(f, .16, 'tri', .006, .07)); await save(name, s, .42);
}
// The swing window chirps: one short soft tone per pitch read (favorable high, difficult low).
for (const [name, f] of [['zone-favorable', 880], ['zone-neutral', 659.25], ['zone-difficult', 440]]) {
  const s = make(.09); add(s, 0, .09, tone(f, .09, 'sine', .004, .05)); await save(name, s, .32);
}
// Out: a low robotic double clunk. Safe: a soft rising pair.
{ const s = make(.32); add(s, 0, .12, tone(196, .12, 'square', .003, .05)); add(s, .13, .16, tone(147, .16, 'square', .003, .08)); await save('out', s, .42); }
{ const s = make(.3); add(s, 0, .12, tone(523.25, .12, 'tri')); add(s, .11, .18, tone(783.99, .18, 'tri')); await save('safe', s, .4); }
// Run scores: a bright little three-note ping (rare).
{ const s = make(.42); [[659.25, 0], [880, .09], [1318.5, .18]].forEach(([f, at]) => add(s, at, .22, tone(f, .22, 'sine', .004, .12))); await save('run', s, .5); }
// Scuffle: servo whirs and clanks.
{ const s = make(.5), lp = lowPass(1800);
  add(s, 0, .5, t => Math.sin(TAU * (220 + 180 * Math.sin(TAU * 6 * t)) * t) * env(t, .5, .02, .2) * .5);
  add(s, .1, .12, t => lp(noise()) * Math.exp(-t * 30)); add(s, .32, .12, t => lp(noise()) * Math.exp(-t * 30));
  await save('scuffle', s, .45); }
console.log('Robot Baseball sounds written to', out);
