/** npm run eval:books -- <reading.json> [corrected.castatlas] [--verbose]: how good a reading of a whole book is */
import { readFileSync } from 'node:fs';
import { compare, faults, type Reading } from './score';

const args = process.argv.slice(2), files = args.filter((a) => !a.startsWith('--')), verbose = args.includes('--verbose');
if (!files.length) throw new Error('Which reading? npm run eval:books -- <reading.json> [corrected.castatlas]');
const [reading, corrected] = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Reading);
const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(b, 1))}%`;
const f = faults(reading);
console.log(`${f.people} people, ${f.places} places | loose rooms ${f.looseRooms.length}, same place twice ${f.samePlaceTwice.length} | whereabouts ${f.whereabouts}: unknown ${pct(f.unknown, f.whereabouts)}, not on the list ${pct(f.unlisted, f.whereabouts)} | ships in a port they left ${f.stale} of ${f.afloat}`);
if (verbose) console.log('  loose:', f.looseRooms.join('; '), '\n  twice:', f.samePlaceTwice.join('; '));
if (corrected) {
  const c = compare(reading, corrected), { same, inside, different, unknown } = c.where, all = same + inside + different + unknown;
  console.log(`against the corrected copy, ${c.chapters} chapters: same place ${pct(same, all)}, one inside the other ${pct(inside, all)}, different ${pct(different, all)}, unknown ${pct(unknown, all)} (of ${all})`);
  console.log(`  one person here, two there: ${c.merged.join('; ') || 'none'}\n  two here, one there: ${c.split.join('; ') || 'none'}`);
  console.log(`  not found, in chapters: ${c.absent.slice(0, 12).map(([n, k]) => `${n} ${k}`).join(', ') || 'none'}\n  only here: ${c.extra.slice(0, 12).map(([n, k]) => `${n} ${k}`).join(', ') || 'none'}`);
  if (verbose) for (const d of c.differences) console.log('   ', d);
}
