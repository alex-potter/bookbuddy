import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character, LocationInfo } from '@/types';
import { mergeDelta } from '../ai-shared';
import { buildingsNotOutsides, linkCharacters, nameLate, placeInside, setSail, forgetShortNames, placeByName, isSamePlace, nameInside, placeAliases, renameRooms, addParents, addWhereabouts, checkPlaces, dropTitles, formatPlaces, nameRooms, placesAround, relinkPlaces, roomsIndoors } from '../place-tree';

const place = (name: string, size?: LocationInfo['size'], parentLocation?: string, extra: Partial<LocationInfo> = {}): LocationInfo =>
  ({ name, description: '', ...(size && { size }), ...(parentLocation && { parentLocation }), ...extra });
const person = (name: string, currentLocation: string) =>
  ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation }) as unknown as Character;

/** Merge one list of places per chapter and return "child < parent < grandparent" for each. */
function chapters(...lists: LocationInfo[][]) {
  let result: AnalysisResult = { characters: [], summary: '' };
  for (const updatedLocations of lists) result = mergeDelta(result, { updatedLocations });
  const all = result.locations ?? [];
  return all.map((p) => [p, ...placesAround(p, all)].map((x) => x.name).join(' < '));
}

describe('building the tree', () => {
  it('links a chain whatever order the places are listed in', () => {
    expect(chapters([place('Cabin', 'room', 'Rocinante'), place('Rocinante', 'site', 'the Belt'), place('Belt', 'region', 'Sol'), place('Sol', 'cosmos')]))
      .toContain('Cabin < Rocinante < Belt < Sol');
  });

  it('leaves a place unplaced when its parent is smaller, itself, missing or a loop', () => {
    expect(chapters([place('Roke', 'region', 'Great House'), place('Great House', 'site')])).toEqual(['Roke', 'Great House']);
    expect(chapters([place('Overfell', 'region', 'Re Albi'), place('Re Albi', 'region', 'Overfell')])).toEqual(['Overfell < Re Albi', 'Re Albi']);
    expect(chapters([place('Inn', 'site', 'England')])).toEqual(['Inn']);
  });

  it('makes a position more exact, but does not move a fixed place elsewhere', () => {
    const club = place('Club', 'site', 'London');
    const london = place('London', 'settlement');
    const street = place('Pall Mall', 'district');
    expect(chapters([club, london], [place('Club', 'site', 'Pall Mall'), street])).toContain('Club < Pall Mall < London');
    expect(chapters([place('Club', 'site', 'Pall Mall'), street], [club, london])).toContain('Club < Pall Mall < London');
    expect(chapters([club, london], [place('Club', 'site', 'Paris'), place('Paris', 'settlement')])).toContain('Club < London');
  });

  it('moves a ship, and everything aboard, to its latest position', () => {
    const ship = (at: string) => place('Shadow', 'site', at, { moves: true });
    expect(chapters([ship('Gont'), place('Gont', 'region'), place('Hold', 'room', 'Shadow')], [ship('Roke'), place('Roke', 'region')]))
      .toContain('Hold < Shadow < Roke');
  });

  it('keeps a place apart from a smaller one that shares its name', () => {
    expect(chapters([place('Gont', 'region'), place('Gont Port', 'settlement', 'Gont')])).toEqual(['Gont', 'Gont Port < Gont']);
    expect(chapters([place('Admiral Benbow', 'site')], [place('Admiral Benbow parlour', 'room', 'Admiral Benbow')])).toHaveLength(2);
    expect(chapters([place('Roke', 'region')], [place('Roke Island', 'region')])).toEqual(['Roke Island']);
  });

  it('follows a parent that is later known by a longer name', () => {
    expect(chapters([place('Roke', 'region'), place('Great House', 'site', 'Roke')], [place('Roke Island', 'region')])).toContain('Great House < Roke Island');
  });
});

describe('rooms and parents', () => {
  it('names a nameless room after its building, so two ships keep their own bridges', () => {
    const { places, renamed } = nameRooms([
      place('bridge', 'room', 'the Donnager'), place('Hall of Fire', 'room', 'Rivendell'), place('corridor', 'room', 'Knight'), place('corridor', 'room', 'Donnager'),
      place('Benbow parlour', 'room', 'Benbow'), place('cellar', 'room', 'the house'),
    ]);
    expect(places.map((p) => p.name)).toEqual(['Donnager bridge', 'Hall of Fire', 'Knight corridor', 'Donnager corridor', 'Benbow parlour', 'cellar']);
    expect([...renamed]).toEqual([['bridge', 'Donnager bridge']]);
    expect(nameRooms([place('store', 'room', 'Unknown')]).places[0].name).toBe('store');
    expect(chapters([place('bridge', 'room')], places.slice(0, 1))).toEqual(['bridge', 'Donnager bridge']);
    const canterbury = nameRooms([place('bridge', 'room', 'Canterbury')]).places;
    expect(chapters([place('Canterbury', 'site'), ...canterbury], [place('Donnager', 'site'), ...places.slice(0, 1).map((p) => ({ ...p, parentLocation: 'Donnager' }))]))
      .toEqual(['Canterbury', 'Canterbury bridge < Canterbury', 'Donnager', 'Donnager bridge < Donnager']);
  });

  it('adds a parent the model forgot to list, if it has a name', () => {
    const added = (parent: string, known: LocationInfo[] = []) => addParents([place('bridge', 'room', parent)], known).slice(1).map((p) => p.name);
    expect(added('Canterbury')).toEqual(['Canterbury']);
    expect(added('the ship')).toEqual([]);
    expect(added('Unknown')).toEqual([]);
    expect(added('the Canterbury', [place('Canterbury')])).toEqual([]);
  });
});

describe('addWhereabouts', () => {
  const text = 'They rode from Pentos to Drogo’s manse. The Khal laughed. With that, Ned went down to the crypt.';
  const added = (at: string, listed: LocationInfo[] = [], known: LocationInfo[] = []) =>
    addWhereabouts(listed, known, [person('Dany', at), person('Drogo', at)], text).places.slice(listed.length).map((p) => p.name);

  it('lists the place where someone is when the model forgot to', () => {
    expect(added("Khal Drogo's manse")).toEqual(["Khal Drogo's manse"]);
    expect(added("Khal Drogo's manse", [], [place("Khal Drogo's manse")])).toEqual([]);
    expect(added('Pentos, upstairs', [place('Pentos')])).toEqual([]);
  });

  it('leaves out anything vague, unnamed or not in the text', () => {
    for (const at of ['crypt', 'Winterfell', 'With Ned', 'road to Pentos', 'Unknown', '']) expect(added(at)).toEqual([]);
  });
});

describe('rooms people pass through', () => {
  const text = 'They ate in the Great Hall, then went down to the dungeons. Later the library was closed.';
  const castle = place('Hogwarts castle', 'site');
  const go = (stops: string[], known: LocationInfo[] = [castle]) => {
    const { places, people } = addWhereabouts([], known, [{ ...person('Harry', stops[stops.length - 1]), stops }], text);
    return { places: places.map((p) => `${p.name} < ${p.parentLocation ?? '-'}`), stops: people[0].stops };
  };

  it('keeps them, inside the building they are in', () => {
    expect(go(['Hogwarts castle', 'Great Hall', 'dungeons', 'Hogwarts castle'])).toEqual({
      places: ['Great Hall < Hogwarts castle', 'Hogwarts castle dungeons < Hogwarts castle'],
      stops: ['Hogwarts castle', 'Great Hall', 'Hogwarts castle dungeons', 'Hogwarts castle'],
    });
  });

  it('needs a room to be in the text, and an unnamed one to have a building', () => {
    expect(go(['Hogwarts castle', 'kitchens']).places).toEqual([]);
    expect(go(['dungeons', 'library']).places).toEqual([]);
  });

  it('puts a room after a scene outdoors in the building next to it', () => {
    const field = place('Quidditch field', 'site', 'Hogwarts castle');
    expect(go(['Quidditch field', 'dungeons'], [castle, field]).places).toEqual(['Hogwarts castle dungeons < Hogwarts castle']);
    expect(go(['Quidditch field', 'dungeons'], [place('Quidditch field', 'site')]).places).toEqual([]);
  });

  it('tells apart the same room in two buildings', () => {
    const manor = place('Malfoy Manor', 'site'), dungeons = place('Hogwarts castle dungeons', 'room', 'Hogwarts castle', { aliases: ['dungeons'] });
    expect(go(['Malfoy Manor', 'dungeons'], [castle, manor, dungeons]).stops).toEqual(['Malfoy Manor', 'Malfoy Manor dungeons']);
    expect(go(['Hogwarts castle', 'dungeons'], [castle, manor, dungeons]).places).toEqual([]);
  });
});

it('does not take a train or the grounds for the castle that shares their name', () => {
  expect(chapters([place('Hogwarts Express', 'site')], [place('Hogwarts')])).toEqual(['Hogwarts Express', 'Hogwarts']);
  expect(chapters([place('Hogwarts')], [place('Hogwarts castle', 'site')])).toEqual(['Hogwarts castle']);
  expect(chapters([place('Prancing Pony')], [place('The Prancing Pony inn', 'site')])).toHaveLength(1);
});

describe('checkPlaces with an unnamed parent', () => {
  it('needs all of its words together', () => {
    const text = 'The village lay in the woods, and Rand walked on.\n\nPast the old stone mill stood a well.';
    const parent = (name: string) => checkPlaces([place("Emond's Field", 'settlement', name, { parentQuote: 'The village lay in the woods' })], text)[0].parentLocation;
    expect(parent('flat and empty land')).toBeUndefined();
    expect(parent('the old stone mill')).toBe('the old stone mill');
    expect(parent('the woods')).toBe('the woods');
  });
});

it('keeps a place apart from the one it is near, and rooms of two inns apart', () => {
  expect(chapters([place('a village near Caemlyn', 'settlement')], [place('Caemlyn', 'settlement')])).toHaveLength(2);
  expect(chapters([place('Stag and Lion kitchen', 'room', undefined, { aliases: ['kitchen'] })], [place('Queen’s Blessing kitchen', undefined, undefined, { aliases: ['kitchen'] })])).toHaveLength(2);
});

it('joins an unnamed place to a named one only when an alias says so', () => {
  expect(chapters([place('castle', 'settlement')], [place('Castle Black', 'settlement')])).toEqual(['castle', 'Castle Black']);
  expect(chapters([place('castle', 'settlement')], [place('Castle Darry', 'settlement', undefined, { aliases: ['the castle'] })])).toEqual(['Castle Darry']);
});

it('drops a numbered chapter title listed as a place, but not a place the chapter is named after', () => {
  const places = [place("Emond's Field"), place('5 Winternight', 'site', "Emond's Field"), place('barn', 'site', '5 Winternight')];
  const { places: left, around } = dropTitles(places, '5 Winternight');
  expect(left.map((p) => [p.name, p.parentLocation])).toEqual([["Emond's Field", undefined], ['barn', "Emond's Field"]]);
  expect(around.get('5 winternight')).toBe("Emond's Field");
  expect(dropTitles([], '5 Winternight').around.has('5 winternight')).toBe(true); // someone may still be said to be there
  expect(dropTitles([place('Rivendell')], 'Rivendell').places).toHaveLength(1);
});

describe('checkPlaces', () => {
  const text = 'It was an imposing edifice in Pall Mall.\n\nHe sat down.';
  const check = (extra: Partial<LocationInfo>) => checkPlaces([place('Reform Club', 'site', 'Pall Mall', extra)], text)[0].parentLocation;

  it('needs a region to be mentioned near its parent, and any parent to be named', () => {
    const text = `The Shire was far away. ${'They walked on. '.repeat(60)}So ended the Emyn Muil. Ithilien, a part of Gondor, lay ahead. The tower stood dark.`;
    const parent = (p: LocationInfo) => checkPlaces([{ ...p, parentQuote: 'So ended the Emyn Muil' }], text)[0].parentLocation;
    expect(parent(place('Emyn Muil', 'region', 'The Shire'))).toBeUndefined();
    expect(parent(place('Ithilien', 'region', 'Gondor'))).toBe('Gondor');
    expect(parent(place('Dark tower', 'site', 'Mordor'))).toBeUndefined();
    expect(parent(place('Dark tower', 'site', 'Ithilien'))).toBe('Ithilien');
  });

  it('keeps a parent only when the text supports it', () => {
    expect(check({ parentQuote: 'an imposing edifice in Pall Mall' })).toBe('Pall Mall');
    // Quoted from memory, but the chapter does name the street.
    expect(check({ parentQuote: 'a famous club in Pall Mall' })).toBe('Pall Mall');
    expect(check({ size: 'district', parentQuote: 'a famous club in Pall Mall' })).toBeUndefined();
    expect(check({})).toBeUndefined();
  });
});

describe('relinkPlaces', () => {
  it('repairs older books: loops, missing parents and old names', () => {
    const fixed = relinkPlaces([place('A', undefined, 'B'), place('B', undefined, 'A'), place('C', undefined, 'gone'), place('D', undefined, 'bee'), place('Bee Hall', undefined, undefined, { aliases: ['Bee'] })]);
    expect(fixed.map((p) => p.parentLocation)).toEqual([undefined, 'A', undefined, 'Bee Hall', undefined]);
  });
});

describe('character locations', () => {
  const at = (currentLocation: string) =>
    mergeDelta({ characters: [], summary: '' }, { updatedCharacters: [person('Jim', currentLocation)], updatedLocations: [place('Admiral Benbow inn', 'site'), place('Emerald City', 'settlement')] })
      .characters[0].currentLocation;

  it('uses the listed place when the text names it', () => {
    expect(at('the admiral benbow inn')).toBe('Admiral Benbow inn');
    expect(at('Admiral Benbow inn, upstairs')).toBe('Admiral Benbow inn');
  });

  it('does not mistake a destination for a position', () => {
    expect(at('The road, on the way to the Emerald City')).toBe('The road, on the way to the Emerald City');
    expect(at('Unknown')).toBe('Unknown');
  });
});

describe('formatPlaces', () => {
  const list = (places: LocationInfo[], text: string, budget = 1000, characters: Character[] = []) => formatPlaces({ locations: places, characters }, text, budget).split('\n').map((l) => l.replace(/^- | \(.*$|, (in|not) .*$/g, ''));

  it('lists places the text names, with what they are inside, and stops at the budget', () => {
    const places = [place('Kansas', 'region'), place('Oz', 'region'), place('Munchkin Country', 'region', 'Oz', { kind: 'country' })];
    expect(formatPlaces({ locations: places, characters: [] }, 'She reached Munchkin Country.', 1000).split('\n')).toEqual(['- Munchkin Country (country, region), in Oz', '- Oz (region), not placed']);
    expect(list(places, 'She reached Munchkin Country.', 50)).toHaveLength(1);
  });

  it('leaves out a cave from the book before, so that "a chamber" is not taken for it', () => {
    const places = [place('Cave of the Ridges', 'site'), place('Cave of the Ridges chamber', 'room', 'Cave of the Ridges'), place('Keep', 'site'), place('Keep bedroom', 'room', 'Keep'), place('Keep hall', 'room', 'Keep')];
    expect(list(places, 'Paul sat in a chamber.', 1000, [person('Paul', 'Keep bedroom'), person('Otheym', 'Cave of the Ridges chamber')])).toEqual(['Keep bedroom', 'Keep', 'Keep hall']);
  });

  it('forgets where someone was who has not been seen for long', () => {
    const known = { locations: [place('Cave', 'site')], characters: [{ ...person('Harah', 'Cave'), lastSeen: 'Chapter 41' }] };
    expect(formatPlaces(known, 'Harah spoke.', 1000, ['Chapter 40', 'Chapter 41'])).toContain('Cave');
    expect(formatPlaces(known, 'Harah spoke.', 1000, ['Chapter 7'])).toBe('');
  });

  it('knows a place by part of its name or its initials', () => {
    const places = [place('United Nations complex in the Hague', 'site'), place('Io', 'world')];
    expect(list(places, 'Bobbie left the UN complex.')).toEqual(['United Nations complex in the Hague']);
  });
});

it('leaves out of a room’s name what the places around it already say', () => {
  expect(nameInside('Hogwarts castle grounds unused classroom', ['Hogwarts castle grounds'])).toBe('unused classroom');
  expect(nameInside('number four, Privet Drive living room', ['number four, Privet Drive', 'Privet Drive'])).toBe('living room');
  expect(nameInside('London Bridge', ['London'])).toBe('London Bridge');
  expect(nameInside('Donnager bridge', [])).toBe('Donnager bridge');
  expect(nameInside('great hall', ['great hall'])).toBe('great hall');
});

it('puts rooms in the building, not on its grounds', () => {
  const places = roomsIndoors([
    { name: 'trophy room', description: '', size: 'room', parentLocation: 'Hogwarts castle grounds' },
    { name: 'lawn', description: '', size: 'site', parentLocation: 'Hogwarts castle grounds' },
  ]);
  expect(places.map((p) => [p.name, p.parentLocation])).toEqual([
    ['trophy room', 'Hogwarts castle'], ['lawn', 'Hogwarts castle grounds'], ['Hogwarts castle grounds', 'Hogwarts castle'],
  ]);
});

describe('names of ships and stations', () => {
  const place = (name: string, more: object = {}) => ({ name, description: '', ...more }) as Parameters<typeof isSamePlace>[0];
  const same = (a: ReturnType<typeof place>, b: ReturnType<typeof place>) => isSamePlace(a, b, () => false);
  const ship = { size: 'site', moves: true };

  it('knows a ship by its short name and without its navy', () => {
    expect(same(place('MCRN Donnager', ship), place('Donnager', ship))).toBe(true);
    expect(same(place('HMS Victory', ship), place('Victory', ship))).toBe(true);
    expect(same(place('UN Headquarters'), place('Headquarters'))).toBe(true);
    expect(same(place('II Corps HQ'), place('IV Corps HQ'))).toBe(false);
    expect(same(place('Agatha King', ship), place('the King', ship))).toBe(true);
    expect(same(place('Weeping Somnambulist', ship), place('Somnambulist', { size: 'site' }))).toBe(true);
    expect(same(place('Agatha King', ship), place('Agatha King bridge', { size: 'room' }))).toBe(false);
  });

  it('takes a station for the asteroid it is in, but not for a district', () => {
    expect(same(place('Ceres', { size: 'world' }), place('Ceres Station', { size: 'settlement' }))).toBe(true);
    expect(same(place('Paddington', { size: 'district' }), place('Paddington station', { size: 'site' }))).toBe(false);
  });

  it('does not take the place around it for another name', () => {
    expect(placeAliases('Ceres Station port level', ['Ceres Station', 'port level', 'ceres station port level'])).toEqual(['port level']);
    expect(placeAliases('Hogwarts castle', ['Hogwarts'])).toEqual(['Hogwarts']);
    expect(placeAliases('Rocinante', ['Tachi', 'Roci'])).toEqual(['Tachi', 'Roci']);
  });

  it('renames the rooms of a ship that got a new name', () => {
    const rooms = renameRooms([place('Rocinante', { ...ship, aliases: ['Tachi'] }), place('Tachi galley', { size: 'room', parentLocation: 'Rocinante' }), place('Rocinante galley', { size: 'room', parentLocation: 'Rocinante' }), place('tachi Captain\'s ops', { size: 'room', parentLocation: 'Rocinante' })]);
    expect(rooms.map((r) => r.name)).toEqual(['Rocinante', 'Rocinante galley', "Rocinante Captain's ops"]);
    expect(rooms[1].aliases).toEqual(['Tachi galley']);
  });
});

it('puts a room where its own name says it is', () => {
  const known = [{ name: 'Somnambulist', description: '', size: 'site' as const, moves: true }, { name: 'London', description: '', size: 'settlement' as const }];
  const placed = placeByName([
    { name: 'Avasarala’s house kitchen', description: '' }, { name: 'Avasarala’s house backyard', description: '' }, { name: 'Somnambulist galley', description: '', size: 'room' },
    { name: 'London Bridge', description: '', size: 'site' }, { name: 'London hospital', description: '', size: 'site' }, { name: 'London road', description: '' }, { name: 'Somnambulist hallways', description: '', size: 'district' }, { name: 'Jim’s house', description: '' },
  ], known);
  expect(placed.map((p) => [p.name, p.parentLocation])).toEqual([
    ['Avasarala’s house kitchen', 'Avasarala’s house'], ['Avasarala’s house backyard', 'Avasarala’s house'], ['Somnambulist galley', 'Somnambulist'],
    ['London Bridge', undefined], ['London hospital', 'London'], ['London road', undefined], ['Somnambulist hallways', 'Somnambulist'], ['Jim’s house', undefined], ['Avasarala’s house', undefined],
  ]);
});

it('stops calling the hotel room on Eros just "hotel room" once the story has left', () => {
  const r = {
    summary: '', characters: [{ name: 'Holden', currentLocation: 'Rocinante galley' }] as Character[],
    locations: [{ name: 'Eros', description: '', size: 'world' }, { name: 'Eros hotel room', description: '', size: 'room', parentLocation: 'Eros', aliases: ['hotel room'] },
      { name: 'Rocinante', description: '', size: 'site' }, { name: 'Rocinante galley', description: '', size: 'room', parentLocation: 'Rocinante', aliases: ['galley'] }] as LocationInfo[],
  };
  const aliases = (text: string) => forgetShortNames(r, text).locations!.flatMap((l) => l.aliases ?? []);
  expect(aliases('Holden woke in a hotel room.')).toEqual(['galley']);
  expect(aliases('Eros was quiet. The hotel room was dark.')).toEqual(['hotel room']);
});

describe('ships that leave', () => {
  const place = (name: string, parentLocation?: string, more: object = {}) => ({ name, description: '', parentLocation, ...more }) as LocationInfo;
  const locations = [place('Ganymede'), place('Ganymede tunnels', 'Ganymede'), place('Tycho Station', 'Ganymede', { moves: true }), place('Rocinante', 'Tycho Station', { moves: true }), place('Rocinante galley', 'Rocinante')];
  const at = (...where: string[]) => ({ summary: '', locations, characters: where.map((currentLocation, i) => ({ name: `P${i}`, currentLocation }) as Character) });
  const ports = (r: AnalysisResult, placed: string[] = []) => setSail(r, new Set(['P0', 'P1']), new Set(placed)).locations!.filter((l) => l.moves).map((l) => l.parentLocation);

  it('takes a ship out of port when people are aboard and nobody is ashore', () => {
    expect(ports(at('Rocinante galley', 'Rocinante'))).toEqual([undefined, undefined]);
    expect(ports(at('Rocinante galley', 'Tycho Station'))).toEqual([undefined, 'Tycho Station']);
  });

  it('leaves it there while someone is ashore, the chapter says so, or nobody is aboard', () => {
    expect(ports(at('Rocinante galley', 'Ganymede tunnels'))).toEqual(['Ganymede', undefined]);
    expect(ports(at('Rocinante galley'), ['rocinante', 'tycho station'])).toEqual(['Ganymede', 'Tycho Station']);
    expect(ports(at('Ganymede tunnels'))).toEqual(['Ganymede', 'Tycho Station']);
  });
});

describe('names of rooms', () => {
  it('does not say a word twice when a room takes its building’s name', () => {
    const named = (room: string, owner: string) => nameRooms([place(room, 'room', owner)]).places[0].name;
    expect(named('hotel lobby', 'Las Vegas hotel')).toBe('Las Vegas hotel lobby');
    expect(named('convention center seminar room', 'The Vortex SF convention')).toBe('Vortex SF convention center seminar room');
    expect(named('hotel', 'Las Vegas hotel')).toBe('hotel');
    expect(named('lobby', 'Las Vegas hotel')).toBe('Las Vegas hotel lobby');
  });

  it('names a nameless house after its village, and forgets the short name once the story leaves', () => {
    const { places } = nameRooms([place('house', 'site', 'Tifan’s Well'), place('wagon', 'site', 'Tifan’s Well', { moves: true }), place('hills', 'region', 'Cairhien')]);
    expect(places.map((p) => p.name)).toEqual(['Tifan’s Well house', 'wagon', 'hills']);
    const all = [place('Tifan’s Well', 'settlement'), places[0]];
    const known = (text: string) => forgetShortNames({ characters: [person('Moiraine', 'Tifan’s Well house')], locations: all, summary: '' }, text).locations![1].aliases;
    expect(known('Moiraine sat down.')).toEqual(['house']);
    expect(known('They rode back to Tifan’s Well.')).toEqual(['house']);
    expect(known('Rand saw a house in Falme.')).toEqual([]);
  });

  it('keeps what is inside a renamed house in it, and the gardens of two towns apart', () => {
    const { places } = nameRooms([place('house', 'site', 'Falme'), place('room under the eaves', 'room', 'house'), place('Baron’s keep', 'site', 'Giedi Prime')]);
    expect(places.map((p) => `${p.name} < ${p.parentLocation}`)).toEqual(['Falme house < Falme', 'room under the eaves < Falme house', 'Baron’s keep < Giedi Prime']);
    expect(chapters([place('Arafel', 'region'), place('garden', 'site', 'Arafel')], [place('White Tower', 'site'), place('White Tower garden', 'site', 'White Tower', { aliases: ['garden'] })]))
      .toEqual(['Arafel', 'Arafel garden < Arafel', 'White Tower', 'White Tower garden < White Tower']);
  });
});

it('takes a place inside other words for that place only if they are about it', () => {
  const places = [place('Hogwarts castle', 'site'), place('Hogwarts castle kitchens', 'room', 'Hogwarts castle', { aliases: ['kitchens'] }), place('Admiral Benbow', 'site')];
  const at = (where: string) => linkCharacters([person('Dobby', where)], places)[0].currentLocation;
  expect(at('castle kitchens')).toBe('Hogwarts castle kitchens');
  expect(at('kitchens, by the fire')).toBe('Hogwarts castle kitchens');
  expect(at('soup kitchens')).toBe('soup kitchens');
  expect(at('old Admiral Benbow inn, upstairs')).toBe('Admiral Benbow');
});

it('does not put a train on the Red Line because the chapter mentions another line', () => {
  const parent = (text: string) => checkPlaces([place('engine car', 'room', 'Red Line', { parentQuote: 'not in the text at all' })], text)[0].parentLocation;
  expect(parent('They rode the Vermillion line to station 60.')).toBeUndefined();
  expect(parent('They rode the Red line to station 60.')).toBe('Red Line');
});

it('names a clearing once it is known where it is', () => {
  const [hollow, clearing] = [place('Kinslayer’s Dagger hollow', 'site', 'Kinslayer’s Dagger', { aliases: ['hollow'] }), place('clearing', 'site', 'hollow')];
  expect(nameLate([place('Kinslayer’s Dagger', 'region'), hollow, clearing])[2]).toMatchObject({ name: 'Kinslayer’s Dagger hollow clearing', aliases: ['clearing'] });
  expect(nameLate([place('hollow', 'site'), clearing])[1].name).toBe('clearing');
});

it('needs all of a boat’s name before its deck is just "the deck" again', () => {
  const deck = place('River Queen deck', 'room', 'River Queen', { aliases: ['deck'] });
  const aliases = (text: string) => forgetShortNames({ characters: [], locations: [place('River Queen', 'site', undefined, { moves: true }), deck], summary: '' }, text).locations![1].aliases;
  expect(aliases('They crossed the River Mora on the deck of the Spray.')).toEqual([]);
  expect(aliases('The River Queen cast off.')).toEqual(['deck']);
});

it('forgets a clearing where somebody was seen long ago', () => {
  const clearing = place('Dagger hollow clearing', 'site', 'Dagger hollow', { aliases: ['clearing'] });
  const r: AnalysisResult = { characters: [{ ...person('Selene', 'Dagger hollow clearing'), lastSeen: '19 Beneath the Dagger' }], locations: [place('Dagger hollow', 'site'), clearing], summary: '' };
  const aliases = (recent?: string[]) => forgetShortNames(r, 'Rand thought of Selene in the clearing.', recent).locations![1].aliases;
  expect(aliases(['43 A Plan'])).toEqual([]);
  expect(aliases(['19 Beneath the Dagger'])).toEqual(['clearing']);
});

it('never puts one planet on another, but a level in its dungeon', () => {
  const inside = (inner: string, outer: string) => {
    const [a, b] = [inner, outer].map((name) => ({ name, description: '', size: 'world' }) as LocationInfo);
    placeInside(a, b, [a, b], 'a quote');
    return a.parentLocation;
  };
  expect(inside('Caladan', 'Arrakis')).toBeUndefined();
  expect(inside('dungeon floor 3', 'World Dungeon')).toBe('World Dungeon');
  expect(inside('Io surface', 'Io')).toBe('Io');
});

it('lets a ship go when the narrator says it took off and nobody is left ashore', () => {
  const person = (name: string, currentLocation: string, stops?: string[]) => ({ name, currentLocation, ...(stops && { stops }) }) as unknown as Character;
  const port = (text: string, ...people: Character[]) => setSail({ summary: '', characters: people, locations: [{ name: 'Harbor town', description: '' }, { name: 'the Grey Gull', description: '', moves: true, parentLocation: 'Harbor town' }] } as AnalysisResult, new Set(people.map((p) => p.name)), new Set(['grey gull']), text).locations?.[1].parentLocation;
  const aboard = person('Ana', 'the Grey Gull', ['Harbor town', 'the Grey Gull']);
  expect(port('They ran up the plank, and the Gull cast off.', aboard)).toBeUndefined();
  expect(port('They ran up the plank and sat down.', aboard)).toBe('Harbor town');
  expect(port('“Has the Gull cast off?” she asked.', aboard)).toBe('Harbor town');
  expect(port('The Gull cast off.', aboard, person('Tom', 'Harbor town'))).toBe('Harbor town');
});

it('offers a place for its own words, not for the planet in its name', () => {
  const place = (name: string, parentLocation?: string) => ({ name, description: '', ...(parentLocation && { parentLocation }) });
  const known = { characters: [], locations: [place('Ganymede'), place('Ganymede special hospital area', 'Ganymede'), place('Ganymede station corridors', 'Ganymede')] };
  const names = (text: string) => formatPlaces(known, text, 9999).split('\n').map((l) => l.replace(/^- ([^,(]+).*$/, '$1').trim());
  expect(names('She woke up in a hospital on Ganymede, with no specific memory.')).toEqual(['Ganymede']);
  expect(names('They ran down the corridors of Ganymede Station.')).toEqual(['Ganymede', 'Ganymede station corridors']);
});

it('puts rooms in the building, not in its outside', () => {
  const outside = { name: 'Hogwarts castle exterior', description: '', parentLocation: 'Scotland' };
  const tree = (places: LocationInfo[], known: LocationInfo[] = []) => buildingsNotOutsides(places, known).map((p) => `${p.name} < ${p.parentLocation ?? '-'}`);
  expect(tree([{ name: 'Great Hall', description: '', size: 'room', parentLocation: 'Hogwarts castle exterior' }], [outside])).toEqual(['Great Hall < Hogwarts castle', 'Hogwarts castle < Scotland', 'Hogwarts castle exterior < Hogwarts castle']);
  // The yard is outside, and an entrance hall is a room.
  expect(tree([{ name: 'flower bed', description: '', size: 'site', parentLocation: 'Hogwarts castle exterior' }, { name: 'coat rack', description: '', size: 'room', parentLocation: 'entrance hall' }])).toEqual(['flower bed < Hogwarts castle exterior', 'coat rack < entrance hall']);
});

it('needs the name of a parent in the chapter, not just its kind', () => {
  const text = 'This is Michio Pa of the Connaught. All through the system, sensors were watching her new course.';
  const places = [place('New Terra system', 'cosmos'), place('Connaught', 'site', 'New Terra system', { parentQuote: 'Michio Pa of the Connaught' })];
  expect(checkPlaces(places, text)[1].parentLocation).toBeUndefined();
});

it('does not put a place inside what it only lies near', () => {
  const text = 'They came to the village of Jarra, not far north of the border with Amadicia. The inn stood in Amadicia.';
  const parent = (name: string, parentQuote: string) => checkPlaces([{ name, description: '', size: 'settlement', parentLocation: 'Amadicia', parentQuote }], text)[0].parentLocation;
  expect(parent('Jarra', 'the village of Jarra, not far north of the border with Amadicia')).toBeUndefined();
  expect(parent('inn', 'The inn stood in Amadicia')).toBe('Amadicia');
});
