import { expect, it } from 'vitest';
import type { AnalysisResult, Character, LocationInfo } from '@/types';
import { mergeDelta } from '../ai-shared';
import { calledFor, capitalsFrom, haveOtherNumbers, isLevel, numberedKey } from '../names';
import { addParents, checkPlaces, comeAlong, fixCapitals, formatPlaces, forgetShortNames, hideLeftBehind, levelNote, nameRooms, onThisLevel, renameRooms } from '../place-tree';

const place = (name: string, more: Partial<LocationInfo> = {}): LocationInfo => ({ name, description: '', size: 'region', ...more });
const merged = (...names: string[]) => names.reduce<AnalysisResult>((r, n) => mergeDelta(r, { updatedLocations: [place(n)] }), { characters: [], summary: '' }).locations!.map((l) => l.name);

it('keeps the numbered levels of a dungeon or a ship apart', () => {
  expect(merged('Floor 3', 'Floor 13', 'Floor 1')).toEqual(['Floor 3', 'Floor 13', 'Floor 1']);
  expect(merged('third floor', 'fourth floor')).toHaveLength(2);
  expect(merged('third floor', 'Floor 3', 'the 3rd floor')).toHaveLength(1);
  expect(haveOtherNumbers('Bob-1', 'Bob-2')).toBe(true);
  expect(haveOtherNumbers('Heaven-1', 'Heaven')).toBe(false);
  expect(haveOtherNumbers('floor 4 station 60', 'floor 4 station 75')).toBe(true);
  expect(haveOtherNumbers('floor 4 station 60', 'station 60')).toBe(false);
  expect(numberedKey('Someone')).toBeUndefined();
});

it('gives names the capitals of the book', () => {
  const fix = capitalsFrom('They rode to Fal Dara keep. Main gates stood open, and the main hallway was dark. He met Mara’s aunt in the Great Hall. The hall was cold, and great.');
  expect(fix('fal dara keep')).toBe('Fal Dara keep');
  expect(fix('Main hallway')).toBe('main hallway');
  expect(fix('mara’s house')).toBe('Mara’s house');
  expect(fix('Great Hall')).toBe('Great Hall');
  expect(fix('The Great Hall')).toBe('The Great Hall');
  expect(capitalsFrom('He left the station on Ceres. A sign said PARK, and the park was old.')('Ceres Station')).toBe('Ceres Station');
  expect(capitalsFrom('They found a safe room. The safe room was quiet. A sign said Safe Room. He slept in the Red Room.')('Safe room')).toBe('safe room');
  expect(fix('Winterfell')).toBe('Winterfell');
  const known = [place('Red Keep')];
  expect(fixCapitals([place('red keep'), place('Cold tower', { parentLocation: 'the red keep' })], known, 'The red keep was cold.')).toMatchObject([{ name: 'Red Keep' }, { name: 'cold tower', parentLocation: 'Red Keep' }]);
  const town = 'They came to First Landing first. First Landing had a landing pad. He walked the streets, first slowly. The colony at First Landing slept after the landing.';
  expect(fixCapitals([place('First Landing'), place('First Landing streets', { parentLocation: 'First Landing' }), place('first landing pad')], [], town).map((p) => p.name)).toEqual(['First Landing', 'First Landing streets', 'First Landing pad']);
});

it('gives every floor its own rooms', () => {
  const room = (floor: string) => nameRooms([place('safe room', { size: 'room', parentLocation: floor })]).places[0].name;
  expect([room('third floor'), room('Dungeon Floor 2')]).toEqual(['third floor safe room', 'Dungeon Floor 2 safe room']);
  expect(nameRooms([place('dungeon floor 4 platform', { size: 'site', parentLocation: 'Red Line' })]).places[0].name).toBe('dungeon floor 4 platform');
  expect(['third floor', 'Deck 4', 'the 12th Level'].every(isLevel)).toBe(true);
  expect(['corridor on the third floor', 'the floor', 'Room 101'].some(isLevel)).toBe(false);
});

it('keeps the capitals of a place in the names of its rooms', () => {
  const rooms = renameRooms([place('Cave of the Ridges', { size: 'site' }), place('cave of the Ridges chamber', { size: 'room', parentLocation: 'Cave of the Ridges' }), place('tutorial guild', { size: 'site' }), place('Tutorial Guild Hall', { size: 'room', parentLocation: 'tutorial guild' })]);
  expect(rooms.map((r) => r.name)).toEqual(['Cave of the Ridges', 'Cave of the Ridges chamber', 'tutorial guild', 'Tutorial Guild Hall']);
});

it('takes the safe room of the next floor for another one, whoever stayed behind', () => {
  const at = (name: string, currentLocation: string) => ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation }) as unknown as Character;
  const locations = [place('Floor 1'), place('Floor 2'), place('Floor 1 safe room', { size: 'room', parentLocation: 'Floor 1', aliases: ['safe room'] })];
  const aliases = (...characters: Character[]) => forgetShortNames({ characters, locations, summary: '' }, 'Carl and Mordecai spoke about Floor 1.').locations![2].aliases;
  expect(aliases(at('Carl', 'Floor 2'), at('Mordecai', 'Floor 1'))).toEqual([]);
  expect(aliases(at('Carl', 'Floor 1 safe room'))).toEqual(['safe room']);
});

it('does not offer the rooms of a floor that the main characters have left', () => {
  const at = (name: string, currentLocation: string, importance = 'main') => ({ name, aliases: [], importance, status: 'alive', currentLocation, lastSeen: 'One' }) as unknown as Character;
  const hall = place('old hallway', { size: 'site', parentLocation: 'Floor 1' });
  const locations = [place('Floor 1'), place('Floor 2'), hall, place('old hallway boss room', { size: 'room', parentLocation: 'old hallway', aliases: ['boss room'] }), place('quiet camp', { size: 'site', parentLocation: 'Floor 2' })];
  const offered = (...characters: Character[]) => formatPlaces({ characters, locations }, 'Carl left the quiet camp for the boss room. Mordecai waited in the old hallway on Floor 1.', 5000);
  expect(offered(at('Carl', 'quiet camp'), at('Mordecai', 'old hallway', 'secondary'))).not.toMatch(/boss room|old hallway/);
  expect(offered(at('Carl', 'quiet camp'), at('Mordecai', 'old hallway', 'secondary'))).toMatch(/Floor 1[\s\S]*Floor 2[\s\S]*quiet camp/);
  expect(offered(at('Carl', 'old hallway'))).toMatch(/boss room/);
  expect(offered(at('Carl', 'somewhere new'))).not.toMatch(/boss room/);
});

it('keeps new rooms and old friends off the floors the story has left', () => {
  const at = (name: string, currentLocation: string) => ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation }) as unknown as Character;
  const before: AnalysisResult = { summary: '', characters: [at('Carl', 'quiet camp'), at('Mordecai', 'old guild')], locations: [place('Floor 1'), place('old guild', { size: 'site', parentLocation: 'Floor 1' }), place('Floor 2'), place('quiet camp', { size: 'site', parentLocation: 'Floor 2' })] };
  const text = 'Carl left. Carl ran. Then Carl met Mordecai. Now Carl slept.';
  const parent = (name: string, quote: string) => onThisLevel([place(name, { size: 'room', parentLocation: 'Floor 1', parentQuote: quote })], before, text)[0].parentLocation;
  expect(parent('boss chamber', 'the chamber had doubled in size')).toBe('Floor 2');
  expect(parent('boss chamber', 'back on the first floor, the chamber')).toBe('Floor 1');
  expect(parent('old guild', 'the chamber')).toBe('Floor 1');
  // A visit to an old friend, who comes up nearly as often.
  expect(onThisLevel([place('chamber', { parentLocation: 'Floor 1' })], before, 'Now Carl and Mordecai ate. Then Mordecai spoke. And Mordecai left.')[0].parentLocation).toBe('Floor 2');
  expect(hideLeftBehind(before, text).characters.map((c) => c.currentLocation)).toEqual(['quiet camp', 'Unknown']);
  expect(hideLeftBehind({ ...before, locations: before.locations!.filter((l) => !isLevel(l.name)) }, text).characters[1].currentLocation).toBe('old guild');
});

it('calls people something short', () => {
  expect(calledFor({ name: 'Princess Donut the Queen Anne Chonk', aliases: ['Princess Donut', 'Donut'] })).toBe('Donut');
  expect(calledFor({ name: 'Mrs. Dudley Dursley', aliases: ['Petunia'] })).toBe('Mrs. Dudley');
  expect(calledFor({ name: 'Jim Holden', aliases: ['Holden'] })).toBe('Jim');
  expect(['Lady Jessica', 'the Baron', 'Carl'].map((name) => calledFor({ name }))).toEqual(['Lady Jessica', 'Baron', 'Carl']);
});

it('puts new places on the level where the story is, or on the one it has just reached', () => {
  const carl = { name: 'Carl', aliases: [], importance: 'main', status: 'alive', currentLocation: 'Floor 3' } as unknown as Character;
  const before: AnalysisResult = { summary: '', characters: [carl], locations: [place('Floor 3'), place('old pub', { size: 'site' })] };
  const parents = (...places: LocationInfo[]) => onThisLevel(places, before, 'Carl walked. Carl slept.').map((p) => p.parentLocation);
  expect(parents(place('Over City'), place('village', { size: 'settlement', parentLocation: 'Over City' }), place('old pub'), place('the sky train', { moves: true }))).toEqual(['Floor 3', 'Over City', undefined, undefined]);
  expect(parents(place('Floor 4'), place('Red Line', { parentLocation: 'Floor 4' }), place('warehouse', { size: 'site' }))).toEqual([undefined, 'Floor 4', 'Floor 4']);
  expect(parents(place('Floor 5'), place('warehouse', { size: 'site' }))).toEqual(['Floor 3']); // only talked about, so left out
  // Named only as what is around another place.
  expect(parents(place('warehouse', { size: 'room', parentLocation: 'floor 4' }), place('arena', { size: 'site' }))).toEqual(['floor 4', 'floor 4']);
  expect(addParents([place('warehouse', { parentLocation: 'floor 4' })], before.locations!).map((p) => p.name)).toEqual(['warehouse', 'floor 4']);
  expect(parents(place('bedroom', { size: 'room', parentLocation: 'second floor' }), place('arena', { size: 'site' }))).toEqual(['second floor', 'Floor 3']);
  expect(onThisLevel([place('warehouse')], { ...before, locations: [place('Seattle')] }, 'Carl walked.')[0].parentLocation).toBeUndefined();
  expect(levelNote(before, 'Carl walked.')).toMatch(/"Floor 3"/);
  expect(levelNote({ ...before, locations: [place('Seattle')] }, 'Carl walked.')).toBe('');
});

it('takes along the rooms that have a door on every floor', () => {
  const at = (name: string, currentLocation: string, stops?: string[]) => ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation, ...(stops && { stops }) }) as unknown as Character;
  const locations = [place('Floor 3'), place('pub', { size: 'site', parentLocation: 'Floor 3' }), place('Desperado Club', { size: 'room', parentLocation: 'pub' }), place('Desperado Club bar', { size: 'room', parentLocation: 'Desperado Club' }), place('Floor 4'), place('station', { size: 'site', parentLocation: 'Floor 4' })];
  const parents = (from: string, ...stops: string[]) => {
    const r = comeAlong({ summary: '', characters: [at('Carl', stops.at(-1)!, stops)], locations }, { summary: '', characters: [at('Carl', from)], locations }, new Set(['Carl']));
    return ['Desperado Club', 'Desperado Club bar', 'pub'].map((n) => r.locations!.find((p) => p.name === n)!.parentLocation);
  };
  expect(parents('station', 'Desperado Club bar')).toEqual(['Floor 4', 'Desperado Club', 'Floor 3']);
  const town = comeAlong({ summary: '', characters: [at('Carl', 'town')], locations: [...locations, place('town', { size: 'settlement', parentLocation: 'Floor 3' })] }, { summary: '', characters: [at('Carl', 'station')], locations }, new Set(['Carl']));
  expect(town.locations!.find((p) => p.name === 'town')!.parentLocation).toBe('Floor 3');
  expect(parents('pub', 'Desperado Club bar', 'pub')).toEqual(['pub', 'Desperado Club', 'Floor 3']); // still on the third
  expect(parents('pub', 'Desperado Club bar', 'station')).toEqual(['pub', 'Desperado Club', 'Floor 3']); // before leaving it
});

it('takes the ninth floor for dungeon floor 9 as the place around others', () => {
  const parent = (text: string) => checkPlaces([place('Larracos', { size: 'settlement', parentLocation: 'dungeon floor 9', parentQuote: 'Entering Larracos, City of Dreams.' })], text)[0].parentLocation;
  expect(parent('You are on the ninth floor. Entering Larracos, City of Dreams.')).toBe('dungeon floor 9');
  expect(parent('You are here. Entering Larracos, City of Dreams.')).toBeUndefined();
});
