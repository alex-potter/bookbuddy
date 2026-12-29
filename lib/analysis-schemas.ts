/**
 * JSON Schemas for model output. Providers that support constrained decoding
 * enforce these; the prompts still describe each field's meaning.
 */

type Schema = Record<string, unknown>;

const str: Schema = { type: 'string' };
const strings: Schema = { type: 'array', items: str };
const oneOf = (...values: string[]): Schema => ({ type: 'string', enum: values });
const list = (items: Schema): Schema => ({ type: 'array', items });
const obj = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema =>
  ({ type: 'object', properties, required });

// Prompts allow bare entries for minor characters, so only the basics are required.
const character = obj({
  name: str,
  aliases: strings,
  importance: oneOf('main', 'secondary', 'minor'),
  status: oneOf('alive', 'dead', 'unknown', 'uncertain'),
  lastSeen: str,
  currentLocation: str,
  description: str,
  relationships: list(obj({ character: str, relationship: str })),
  recentEvents: str,
}, ['name', 'aliases', 'importance', 'status']);

const location = obj({
  name: str,
  aliases: strings,
  description: str,
  recentEvents: str,
  relationships: list(obj({ location: str, relationship: str })),
}, ['name', 'description']);

const arc = obj({
  name: str,
  status: oneOf('active', 'resolved', 'dormant'),
  characters: strings,
  summary: str,
});

// Server: one schema per pass
export const CHARACTERS_JSON = obj({ characters: list(character) });
export const CHARACTERS_DELTA_JSON = obj({ updatedCharacters: list(character) });
export const LOCATIONS_JSON = obj({ locations: list(location), summary: str });
export const LOCATIONS_DELTA_JSON = obj({ updatedLocations: list(location), summary: str });
export const ARCS_JSON = obj({ arcs: list(arc) });
export const ARCS_DELTA_JSON = obj({
  updatedArcs: list(arc),
  renamedArcs: list(obj({ from: str, to: str })),
  retiredArcs: strings,
});
export const VERDICTS_JSON = obj({
  verdicts: list(obj({ index: { type: 'integer' }, action: oneOf('keep', 'drop'), reason: str }, ['index', 'action'])),
});

// Browser: everything in one call
export const FULL_JSON = obj({ characters: list(character), locations: list(location), arcs: list(arc), summary: str });
export const DELTA_JSON = obj({
  updatedCharacters: list(character),
  updatedLocations: list(location),
  updatedArcs: list(arc),
  summary: str,
});
