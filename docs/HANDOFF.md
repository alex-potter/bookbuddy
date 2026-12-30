# Handoff: character map

Written 2026-12-29. Delete this file once the work below is done.

## Where things are

- `feat/character-map` has everything and is stacked on `feat/place-tree`. Neither is merged; `main` (and the public site) still has the old app.
- Direction: show where every character is, chapter by chapter. No map images. Touch and portrait only. `CLAUDE.md` covers the place tree, the map, open-with and the visual style.
- `/map-preview` on the dev server shows the map with an invented story.

## 1. Score the place rules (not done)

The final `PLACE_RULES` prompt in `lib/ai-shared.ts` has never been scored: Gemini's 500 free requests a day ran out. The limit resets at midnight Pacific.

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

Normal use is one new chapter at a time. Found by reading the code, not yet seen in use, most important first:

1. **No way to add the next chapter from the map.** The slider only covers analyzed chapters. Moving the bookmark past the last analyzed chapter offers nothing; you have to know to open Workshop. The map needs a "I've read the next chapter" button.
2. **Old positions look current.** Someone who isn't in a chapter keeps their last `currentLocation`, and `buildCharacterMap` treats it as certain. With a split party, Frodo would look settled in one spot for ten chapters that follow Aragorn. Compare `lastSeen` with the chapter and fade them ("last seen ch. 12").
3. **Duplicate cleanup is skipped.** `reconcileResult` only runs for whole books in the queue, not in `handleAnalyze`. Chapter-by-chapter readers never get it, and names revealed later (Strider / Aragorn) are where it matters.
4. **Early mistakes stick.** A fixed place keeps its first size, kind and parent; later chapters can only make the parent more exact. One bad parent in chapter 2 affects everything under it. Planned fix: drag a place into another, and keep that choice.
5. **Told, not shown.** Chapters where people recount distant events (the Council of Elrond) may move characters or add places that are only talked about.
6. **Arcs.** The prompt asks for 3 to 7 and favours merging. Watch for parallel threads being folded together or renamed from chapter to chapter.
7. **The opening view.** It fits everyone on screen, so a scattered cast means a very wide view. It may be better to open on the people in the current chapter.
8. **Storage.** Every chapter stores a full copy of everything. The 67-chapter Earthsea file is 6 MB, the last chapter alone 168 KB, and the whole book is rewritten on each save. Fine now; watch on phones.

Shared complete books: closing the "Where are you in this book?" prompt without choosing shows everything, spoilers included.

## 3. The Lord of the Rings test

`test_books/` (ignored by git) has an EPUB that is **damaged**: 4 MB of it is zeros, 64 of its files can't be read, and BookBuddy refuses it with a technical message. Get a fresh copy first. A friendlier message would help too.

Of the 44 long files that can be read, the median is 37,000 characters and 6 are over 60,000, so those take more than one request. Suggested order: chapters 1 to 3 one at a time, checking the map after each, then on to the Council of Elrond and past the breaking of the Fellowship.

## Android

- Builds need `JAVA_HOME=~/.jdks/temurin-21` and `ANDROID_HOME=~/Android/Sdk`. Use `bash gradlew`.
- A static build deletes `.next`, which breaks a running dev server. Build in a copy with `NEXT_PUBLIC_CAPACITOR=true NEXT_PUBLIC_MOBILE=true npx next build --webpack`, copy `out/` back, then `npx cap sync android`.
- The emulator `dev_api34` runs the app. Wait about 8 seconds after launch before tapping.
- Install on the phone with `adb install -r`, ask first, and never uninstall: that deletes the reader's books.
- The Galaxy has the version from 23:15 on 2026-12-29, and `The Kestrel (sample).bookbuddy` is in its Downloads.

## Not checked

The book structure and upload queue screens since the restyle, a book arriving during an analysis on Android, and how smooth the map is on the real phone.
