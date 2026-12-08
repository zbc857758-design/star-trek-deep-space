// Local development entry point: node tools/sample-kepler-orbit.mjs GAME_SECONDS < elements.json
import { readFileSync } from 'node:fs';
import { compileBoundTwoBody } from '../src/shared/orbits/kepler.js';

try {
  if (process.argv.length !== 3 || !process.argv[2].trim()) throw new Error('Provide game time in seconds');
  const time_s = Number(process.argv[2]);
  const orbit = compileBoundTwoBody(JSON.parse(readFileSync(0, 'utf8')));
  const { period_s, periapsis_m, apoapsis_m } = orbit;
  console.log(JSON.stringify({ time_s, period_s, periapsis_m, apoapsis_m, relative: orbit.sample(time_s) }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
