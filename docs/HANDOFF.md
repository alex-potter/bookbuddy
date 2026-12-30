# Handoff: character map

Written 2026-12-30. Delete this file once the work below is done.

## Where things are

- Everything was merged into `main` on 2026-12-30, which also publishes the public site. `feat/character-map` is at the same commit.
- Goal, in the user's words: accurate tracking of locations and events for characters in complex stories (Lord of the Rings, The Expanse, Malazan, Wheel of Time, Game of Thrones), free, for people who fall asleep, forget, and have kids.
- Touch and portrait only. No map images. No users yet, so old saved books don't matter.
- `CLAUDE.md` explains how each part works. `/map-preview` on the dev server shows the map with an invented story.

## What was tried on real books (Gemini free tier)

| Book | Read | Result |
|---|---|---|
| The Lord of the Rings | all 62 chapters | The Fellowship is followed correctly through Moria, the split, both wars and the Grey Havens. Strider became Aragorn without a duplicate. |
| Gardens of the Moon | first 7 chapters | Paran, the Bridgeburners and the Darujhistan cast are each followed. The city's districts nest correctly. |
| Leviathan Wakes | prologue to chapter 13 | Holden's crew and Miller are followed separately. |
| The Wheel of Time | chapters found only | All 15 books and their chapters are found, including a scanned one. Not analyzed. |

These were judged by reading the results, not against an answer key.

## Next

1. **Score the final version.** Run `npm run eval` for all four books, and read the start of Leviathan Wakes again to check that rooms on different ships stay apart ("Donnager hangar deck"). This was only tested by replaying saved replies. The free quota resets at midnight Pacific.
2. **The Wheel of Time and Game of Thrones.** Neither has been analyzed. Look for characters who are away for many chapters, and people with several names.
3. **On the phone.** The Galaxy has the build from 07:15 on 2026-12-30. Its Downloads folder has the three readings above as `.bookbuddy` files, to open with "Open a book"; ask the user what they thought of them. Check that Back closes sheets in the Android app, that the screen stays on while analyzing, and how smooth the map is with a long book.

## Known mistakes

- **The map can open on the wrong place.** Malazan's chapter 7 opens on Pale, with everyone faded, because the Darujhistan rooms its people are in ("Baruk's study") have no parent, and unplaced people are left out when choosing where to look.
- **An early wrong parent sticks.** "house of Elrond" went inside Hobbiton and stayed there, because a fixed place only gets more exact parents. The reader can move it by hand.
- **Father and son with one surname.** "Sandyman" and "Ted Sandyman" can be joined.
- **A building that moves** takes along people who were left behind: Aunt Em goes to Oz with the house.
- **A bare "bridge"** with no ship named goes to whichever ship used the word first.
- **Regions lose some right parents**, because a region now has to be mentioned near its parent.
- **Very short chapters** cost one request each.

## Android

- Builds need `JAVA_HOME=~/.jdks/temurin-21` and `ANDROID_HOME=~/Android/Sdk`. Use `bash gradlew`.
- A static build deletes `.next`, which breaks a running dev server. Build in a copy with `NEXT_PUBLIC_CAPACITOR=true NEXT_PUBLIC_MOBILE=true npx next build --webpack`, copy `out/` back, then `npx cap sync android`. The web part built without errors this way on 2026-12-30.
- The emulator `dev_api34` runs the app. Wait about 8 seconds after launch before tapping.
- Install on the phone with `adb install -r`, ask first, and never uninstall: that deletes the reader's books.
