/** An invented story for trying the map without an AI key. See /map-preview. */
import type { AnalysisResult, Character, LocationInfo, PlaceSize, Snapshot } from '@/types';

type Place = [name: string, size: PlaceSize, kind: string, parent?: string, moves?: boolean];

const PLACES: Place[] = [
  ['Veyra', 'cosmos', 'solar system'],
  ['Harrow', 'world', 'planet', 'Veyra'],
  ['Tace', 'world', 'moon', 'Veyra'],
  ['The Saltmark', 'region', 'coast', 'Harrow'],
  ['Ondry', 'settlement', 'port town', 'The Saltmark'],
  ['Lantern Quarter', 'district', 'neighborhood', 'Ondry'],
  ['The Blue Heron', 'site', 'inn', 'Lantern Quarter'],
  ['Heron kitchen', 'room', 'kitchen', 'The Blue Heron'],
  ['Heron attic', 'room', 'attic', 'The Blue Heron'],
  ['Ondry docks', 'district', 'docks', 'Ondry'],
  ['Customs house', 'site', 'office', 'Ondry docks'],
  ['Fenwater', 'region', 'marsh', 'Harrow'],
  ['Abbey of Reeds', 'site', 'abbey', 'Fenwater'],
  ['Bell tower', 'room', 'tower', 'Abbey of Reeds'],
  ['Crypt', 'room', 'crypt', 'Abbey of Reeds'],
  ['Kestrel', 'site', 'ship', 'Ondry docks', true],
  ['Kestrel bridge', 'room', 'bridge', 'Kestrel'],
  ['Kestrel hold', 'room', 'hold', 'Kestrel'],
  ['Cold Harbour', 'settlement', 'mining town', 'Tace'],
  ['Shaft Nine', 'site', 'mine', 'Cold Harbour'],
  ['Infirmary', 'site', 'hospital', 'Cold Harbour'],
  ["Orrin's cottage", 'site', 'cottage'],
];

const CAST: Array<[name: string, importance: Character['importance'], description: string]> = [
  ['Isolde Marr', 'main', 'A mapmaker who has never left Ondry.'],
  ['Tobin Vale', 'main', 'Pilot of the Kestrel, in debt to everyone.'],
  ['Sister Agnes', 'main', 'Keeper of the abbey bells.'],
  ['Captain Rook', 'secondary', 'Owns the Kestrel.'],
  ['Wren', 'secondary', 'The innkeeper’s daughter.'],
  ['Hesper Dunn', 'secondary', 'Runs the Blue Heron.'],
  ['Inspector Cole', 'secondary', 'Customs officer with a long memory.'],
  ['Old Orrin', 'minor', 'A retired miner.'],
  ['Dr. Salla', 'minor', 'Doctor at Cold Harbour.'],
];

interface Chapter { title: string; reveals: string[]; moves: Record<string, string>; ship?: string; dead?: string; stops?: Record<string, string[]>; summary: string }

const CHAPTERS: Chapter[] = [
  { title: 'The Blue Heron', reveals: ['Ondry', 'Lantern Quarter', 'The Blue Heron', 'Heron kitchen', 'Heron attic'],
    moves: { 'Isolde Marr': 'Heron attic', Wren: 'Heron kitchen', 'Hesper Dunn': 'Heron kitchen', 'Tobin Vale': 'The Blue Heron' }, summary: 'Isolde finds a map that should not exist.' },
  { title: 'Duty Paid', reveals: ['The Saltmark', 'Ondry docks', 'Customs house', 'Kestrel'],
    moves: { 'Isolde Marr': 'Customs house', 'Inspector Cole': 'Customs house', 'Tobin Vale': 'Kestrel', 'Captain Rook': 'Kestrel' }, summary: 'Cole seizes the map.' },
  { title: 'Bells over Water', reveals: ['Harrow', 'Fenwater', 'Abbey of Reeds', 'Bell tower'],
    moves: { 'Sister Agnes': 'Bell tower', 'Isolde Marr': 'Abbey of Reeds', Wren: 'Abbey of Reeds' },
    stops: { 'Isolde Marr': ['Customs house', 'The Blue Heron', 'Fenwater', 'Abbey of Reeds'], Wren: ['The Blue Heron', 'Fenwater', 'Abbey of Reeds'] }, summary: 'Isolde and Wren reach the abbey.' },
  { title: 'What the Reeds Keep', reveals: ['Crypt', "Orrin's cottage"],
    moves: { 'Sister Agnes': 'Crypt', 'Isolde Marr': 'Crypt', Wren: 'Bell tower', 'Old Orrin': "Orrin's cottage", 'Inspector Cole': 'Unknown' }, summary: 'The crypt holds a second map.' },
  { title: 'Kestrel Rising', reveals: ['Veyra', 'Kestrel bridge', 'Kestrel hold'], ship: 'Veyra',
    moves: { 'Tobin Vale': 'Kestrel bridge', 'Captain Rook': 'Kestrel bridge', 'Isolde Marr': 'Kestrel bridge', Wren: 'Kestrel hold', 'Sister Agnes': 'Abbey of Reeds' }, summary: 'The Kestrel leaves Harrow with a stowaway.' },
  { title: 'Cold Harbour', reveals: ['Tace', 'Cold Harbour', 'Infirmary'], ship: 'Cold Harbour',
    moves: { 'Isolde Marr': 'Cold Harbour', 'Tobin Vale': 'Cold Harbour', Wren: 'Infirmary', 'Dr. Salla': 'Infirmary', 'Inspector Cole': 'Cold Harbour' }, summary: 'Cole is already waiting on Tace.' },
  { title: 'Shaft Nine', reveals: ['Shaft Nine'],
    moves: { 'Isolde Marr': 'Shaft Nine', 'Tobin Vale': 'Shaft Nine', 'Captain Rook': 'Shaft Nine', 'Inspector Cole': 'Shaft Nine' }, dead: 'Captain Rook', summary: 'Rook does not come back up.' },
  { title: 'The Long Way Home', reveals: [], ship: 'Ondry docks',
    moves: { 'Isolde Marr': 'Kestrel bridge', 'Tobin Vale': 'Kestrel bridge', Wren: 'Heron kitchen', 'Sister Agnes': 'The Blue Heron' }, summary: 'The Kestrel comes home without her captain.' },
];

export const sampleTitles = CHAPTERS.map((c) => c.title);

function build(): Snapshot[] {
  const known = new Set<string>();
  const at = new Map<string, string>();
  const dead = new Set<string>();
  const lastSeen = new Map<string, string>();
  let ship = 'Ondry docks';
  return CHAPTERS.map((ch, index) => {
    ch.reveals.forEach((p) => known.add(p));
    Object.entries(ch.moves).forEach(([who, place]) => { at.set(who, place); lastSeen.set(who, ch.title); });
    if (ch.ship) ship = ch.ship;
    if (ch.dead) dead.add(ch.dead);
    const locations: LocationInfo[] = PLACES.filter(([name]) => known.has(name)).map(([name, size, kind, parent, moves]) => {
      const inside = moves ? ship : parent;
      return { name, size, kind, description: `A ${kind}.`, ...(moves && { moves }), ...(inside && known.has(inside) && { parentLocation: inside }) };
    });
    const characters: Character[] = CAST.filter(([name]) => at.has(name)).map(([name, importance, description]) => ({
      name, importance, description, aliases: [], relationships: [], recentEvents: ch.summary, lastSeen: lastSeen.get(name)!,
      status: dead.has(name) ? 'dead' : 'alive', currentLocation: at.get(name)!, ...(ch.stops?.[name] && { stops: ch.stops[name] }),
    }));
    const result: AnalysisResult = { characters, locations, arcs: [], summary: ch.summary };
    return { index, result };
  });
}

export const sampleSnapshots: Snapshot[] = build();
