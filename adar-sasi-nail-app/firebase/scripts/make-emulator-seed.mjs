#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const seed = JSON.parse(readFileSync(join(root, 'firebase/emulator-seed.json'), 'utf8'));
const availability = {};
for (let offset = 1; offset <= 21; offset += 1) {
  const date = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
  const key = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' }).format(date);
  availability[key] = weekday === 'Sat'
    ? { blocked: true, startTimes: {} }
    : { blocked: false, startTimes: { '09:00': true, '10:30': true, '12:00': true, '14:00': true, '16:00': true, '18:00': true } };
}
seed.public.availability = availability;
const out = process.argv[2] || join(root, 'firebase/emulator-seed.generated.json');
writeFileSync(out, JSON.stringify(seed, null, 2) + '\n');
console.log(`Wrote demo-only emulator seed to ${out}`);
