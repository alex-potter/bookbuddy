# Handoff: character map

Written 2026-12-29. Delete this file once the work below is done.

## Where things are

- `feat/character-map` has everything and is stacked on `feat/place-tree`. Neither is merged; `main` (and the public site) still has the old app.
- Direction: show where every character is, chapter by chapter. No map images. Touch and portrait only. `CLAUDE.md` covers the place tree, the map, open-with and the visual style.
- `/map-preview` on the dev server shows the map with an invented story.

## 1. Score the place rules (not done)

The final `PLACE_RULES` prompt (shortened again on 2026-12-29) in `lib/ai-shared.ts` has never been scored: Gemini's 500 free requests a day ran out. The limit resets at midnight Pacific.

Run at most two books at once:

```bash
npm run eval -- --provider gemini --book treasure-island
npm run eval -- --provider gemini --book wizard-of-oz
```

| | Precision / recall | `inside` right, wrong, missed | `linked` right, wrong |
|---|---|---|---|
| Before, first three books | 97 / 78 | 0, 0, 27 | 32, 12 |
| Before, eighty-days | 92 / 86 | 0, 0, 15 | 9, 13 |
| First version of the rules, treasure-island + wizard-of-oz | 98 / 93 | 8, 2, 10 | 32, 2 |

One run each, so a few points is noise. The rules were then changed so that moved places get a new parent, "not placed" ones get filled in later, and compass directions aren't invented. One treasure-island run of an in-between version placed only 2 of 9.

Tune only on those two books. When they look good, run `secret-garden` and `eighty-days` (held out: don't tune on their mistakes), then put the results in `eval/README.md`.

## 2. Long stories, read a chapter at a time

Fixed on 2026-12-29 and tested with a pretend AI, not yet with Gemini:

- The map offers the next chapter ("I've read it"), or everything up to a bookmark moved ahead.
- People who aren't in the current chapter fade and say "last seen in ...". The opening view fits the people who are in it.
- Duplicate people and places are checked for every 5 chapters while reading along (two extra requests).
- A place can be moved by hand (tap it, Move), and later chapters leave it there.
- Failed analyses show their error. Editing while looking back no longer replaces the book's current state.
- Forewords, appendices and title pages are left out. Untitled sections no longer count as new books.
- A shared book that isn't finished offers "Add EPUB", checks that the chapters match, and keeps the analysis it came with.
- The map can follow a chosen group (first button in the character strip), picked by hand or by arc, and remembers it. Try the Fellowship after it splits.
- Closing the reading position prompt shows only the start; "I've finished it" shows everything.

Still to watch with real chapters:

1. **Told, not shown.** At the Council of Elrond people describe distant events. The prompt now says being talked about doesn't move anyone. Check that it works.
2. **Names revealed later.** Strider / Aragorn: does the check after five chapters join them, and does it ever join two real people?
3. **Arcs.** The prompt now asks for one arc per part of a split group. Watch for renames and merging.
4. **Early mistakes.** A place's first size and kind stick. Only its parent can be corrected by hand.
5. **Storage.** Every chapter stores a full copy of everything. Earthsea's 67 chapters take 6 MB.

### Ask first: stops within a chapter

**Don't build this yet.** The user wants to see how big the gap is first. After the first Lord of the Rings chapters are analyzed with Gemini, compare the places people pass through in the text with the one place the map shows for each of them. "Three Is Company" is a good chapter for it, since the hobbits travel all through it. Show the user what was missed, chapter by chapter, and ask whether to go ahead.

Keep the book's own chapters as the unit: readers think in them, and they are the spoiler boundary. The real loss is that the map only keeps where people are when a chapter *ends*, so a chapter that travels through four places shows one.

Proposal: in the same request, ask for each character's places in order (`stops`, at most about 5, each a listed place), ending with `currentLocation`. The trail and slider could then show movement inside a chapter. It costs a longer reply, not more requests.

If they say yes, do it only after the current rules have been scored, and score it as its own change. Then check:

- Long chapters (over 60,000 characters) are already sent in parts, and each part's result is kept in the snapshot's `events`. The map doesn't use that yet.
- Books with very short chapters spend one request on each. If that proves wasteful when catching up, send several short ones together but still save a result for each chapter.

## 3. The Lord of the Rings test

In `test_books/` (ignored by git), use **"The Lord of the Rings - John Ronald Reuel Tolkien.epub"**. The other two files are damaged.

It opens as one book: the prologue and 62 chapters. Five are over 60,000 characters and take two requests, including the Council of Elrond. Read chapters 1 to 3 one at a time, checking the map after each, then go on to Strider, the Council, and past the breaking of the Fellowship. The prologue is an essay about hobbits, so it may be better to start the range at chapter 1.

## Android

- Builds need `JAVA_HOME=~/.jdks/temurin-21` and `ANDROID_HOME=~/Android/Sdk`. Use `bash gradlew`.
- A static build deletes `.next`, which breaks a running dev server. Build in a copy with `NEXT_PUBLIC_CAPACITOR=true NEXT_PUBLIC_MOBILE=true npx next build --webpack`, copy `out/` back, then `npx cap sync android`.
- The emulator `dev_api34` runs the app. Wait about 8 seconds after launch before tapping.
- Install on the phone with `adb install -r`, ask first, and never uninstall: that deletes the reader's books.
- The Galaxy has the build from 23:45 on 2026-12-29, with everything up to following a group. `The Kestrel (sample).bookbuddy` is in its Downloads.

## Not checked

The book structure and upload queue screens since the restyle, a book arriving during an analysis on Android, and how smooth the map is on the real phone.
