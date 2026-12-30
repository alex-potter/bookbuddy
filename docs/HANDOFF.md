# Handoff: character map

Written 2026-12-29. Delete this file once the work below is done.

## Where things are

- `feat/character-map` has everything and is stacked on `feat/place-tree`. Neither is merged; `main` (and the public site) still has the old app.
- Direction: show where every character is, chapter by chapter. No map images. Touch and portrait only. `CLAUDE.md` covers the place tree, the map, open-with and the visual style.
- `/map-preview` on the dev server shows the map with an invented story.

## 1. Score the place rules (done 2026-12-30)

Results are in `eval/README.md`. The rules stay as they are. They helped Eighty Days but not The Secret Garden, which is held out, so don't tune on its mistakes.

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

### Stops within a chapter (built 2026-12-30)

The user said yes. See `CLAUDE.md` for how it works and `eval/README.md` for the scores. With it, "Three Is Company" shows Bag End, Hobbiton, Bywater, Green Hill Country, Woody End. Still wrong there: the hobbits never enter Bywater, Merry stays in Hobbiton instead of reaching Crickhollow, and the hollow tree and the Elves' hall are missing.

Long chapters are sent in parts, and their stops are joined in order. That hasn't been tried on a real one yet; the Council of Elrond is the first.

Very short chapters still cost one request each, unless they are unnamed files, which are now packed together.

### Messy EPUBs (built 2026-12-30)

`lib/epub-sections.ts` sorts out books with everything in one file, chapters scattered over many files, or no chapters. Tested on made-up EPUBs only; try some real messy ones. There are no users yet, so books analyzed before this don't need to be supported: re-adding one may move its chapters.

## 3. The Lord of the Rings test

Chapters 1 to 3 were analyzed with Gemini on 2026-12-30:

- The place tree is right: Bag End in Hobbiton in the Shire, Crickhollow in Buckland.
- Chapter 3 shows Frodo, Sam and Pippin going straight from Bag End to Woodhall. The Tookland, the fir-wood camp, the Woody End and the hollow tree are missing. In chapter 1 the party field is missing, and in chapter 2 the Green Dragon, where Sam starts. Stops now cover part of this.
- "Proudfoot" (Odo) and Sancho Proudfoot were joined by `isSameEntity`. Fixed.
- "Sandyman" (the miller) and Ted Sandyman, his son, are still joined. Their names alone can't tell them apart.
- After chapter 1, Gandalf and Sam were at "Bagshot Row", which isn't on the place list (it has "Number 3 Bagshot Row"). Gandalf had really just left Bag End.

These notes are from before stops were added. Next: chapter 4 onwards.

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
