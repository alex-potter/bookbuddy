# Handoff: character map

Written 2026-12-30. Delete this file once the work below is done.

## START HERE (2026-12-31, 00:10 Pacific)

**The goal, in the user's words:** "simple and reliable", "reliability and accuracy". General engine improvements matter more than polishing single books. The library is analyzed again once the engine stops improving. Always write this handoff before the last 5% of context, then stop.

**State:** everything is committed and pushed. `main` (the website) = `feat/character-map`: the map's own button bar, the panel without Details and Move buttons, lasting colors for people, and names of occupied places that are never cut off. `feat/chapter-moments` (worktree `~/.cache/bookbuddy-work/moments-tree`) holds the events for "Do you remember this?", **waiting for the comparison below**. Android 0.1.3 is the latest release. The user's phone (Galaxy S22, `adb install -r`, ask first) has the same version since 19:34 on 12-30, though it still calls itself 0.1.3. **Next release: 0.1.4**, with all of this.

**New today:** the app is called Cast Atlas (repository, site `/cast-atlas/`, Android ID `app.castatlas`; local folders keep the old name). No spoilers past the bookmark, and none before starting. Three tabs (Map, Chapter, Look up), one chapter bar, one chapter list, "Do you remember this?" to stop partway through a chapter. Exports say model and date, and the library asks for books made with a better model. `CLAUDE.md` explains each.

**Running:** `~/.cache/bookbuddy-work/night.sh bob 5 35 hunt 94 144 gardens 10 40` started at 00:05 on 12-31, with Gemini 3.5 only. It and `ab-moments.sh` belong to the Claude Code window they were started in: they survive `/clear`, but not closing it. Check with `pgrep -af "night.sh|ab-moments"`. If they are gone, run them by hand; reading goes on where it stopped, also when the day's requests run out. The key belongs to the user's Nuvio project, so its daily limit is shared. Don't suggest cycling keys.

After it, `ab-moments.sh` runs by itself: 40 chapters of five books with the old prompt and with moments, both compared with the recorded readings. The result is in `~/.cache/bookbuddy-work/ab-result.txt`, the replies in `ab-before.json` and `ab-moments.json`; `node ab-compare.js` prints it again. If the session was closed, run `ab-moments.sh` by hand once `night.sh` is done. Don't change prompts in the main folder while `night.sh` runs: it uses that code.

**Next, in this order:**
1. **Check the new readings.** Bobiverse: narrators who change by chapter. The Great Hunt: travelling groups in fantasy. **Gardens of the Moon is held out: measure on it, never write rules from its mistakes.** Copy each `<book>-state.json` and `-state-raw.jsonl` into `bench/` (with a `.book` link to `txt/<book>.json`), run `bench.sh <label>`, and check 15 or more random whereabouts with `sample.py`.
   Found in Bobiverse chapters 5 to 17 (the narrator was right in all 13), nothing changed yet. `~/.cache/bookbuddy-work/fix-tree` (branch `fix/readings`, no commits) is a separate copy to work in:
   - **Doubled words in room names**: "Vortex SF convention convention center seminar room", "Las Vegas hotel hotel lobby". `nameRooms` in `lib/place-tree.ts` puts the building's name in front without noticing that it ends with the word the room begins with.
   - **"Training room" is inside the ship Heaven-1**, but it is in the lab on Earth. The model said so in chapters 16 and 17, with quotes that don't show it ("We're going to a secondary operations center", "The room, blue walls, no windows"). For a room, `checkPlaces` only asks that the parent is named in the chapter. In chapter 17 Bob is in virtual rooms aboard, which the model took for the old one.
   - **Remarks taken as nicknames**: "rich guy", "little brother", "what's-her-face". Perhaps drop aliases without a capital that aren't what the text calls them again and again, but "the stranger" is useful.
2. **Events for "Do you remember this?"** The user said yes, because places alone weren't enough: 21 of 48 chapters in Dune and 8 of 26 in Dune Messiah had only one moment. It is built and tested. Read `ab-result.txt`: if "with moments" agrees with the recorded readings about as well as "old prompt again", merge `feat/chapter-moments`, and read a few dozen of the moments for spoilers and dull ones. If not, move the moments to a request of their own.
3. **Release 0.1.4:** version in `package.json` and the lock file, `scripts/sync-android-version.js`, build as described under Android, `scripts/sign-release.sh`, try it on the emulator, then `gh release create`.
4. Analyze the library again, starting with Dune and The Expanse, which were partly read by the weaker backup model.

**Tools** (`~/.cache/bookbuddy-work`, not in the repository because they hold book text): `bench.sh` replays all recorded books with today's rules in seconds, without requests. `sample.py`, `leftover.py`, `ships.py`, `dropped.mts` look for kinds of mistakes, `fixbook.py`, `fixlw.py`, `fixcal.py` hold corrections by hand, `label.py` finds which model made a chapter, `publish1.mts` exports a book. A prompt change can't be replayed. Runs differ a lot, so compare chapter 1 too, where the prompt may be the same. The labelled books are in `eval/README.md`.

**Checks at phone size** (`~/.cache/bookbuddy-work/webkit`, after building into a folder served at :8931, base path `/cast-atlas`): `spoil.js` looks for later names on every screen, `first.js` a book that was not started, `moments.js` stopping partway, `flow.js` the chapter list, `bar.js` the chapter bar, `read.js` reading with faked replies, `lists.js` the Chapter and Look up tabs, `panel.js` that nothing covers the map and its text opens the details. `read.js` needs `tiny.txt` in the output folder; a copy is beside it. `labels.js` pages back through a book and counts names of occupied places that are cut off (0 in five books on 12-30); `labels-sim.mts` counts them over all chapters of all books without a browser (needs a copy of `lib/` beside it). `events.js` checks chapters with events; it needs a book export with `moments` in Chapter 10. Run all after any change to `app/page.tsx`: spoilers were found there twice.

**Known gaps:** a ship may be shown under way during a chapter that stays aboard in port. With several groups in one chapter, their order is a guess. People may stay in a place from the book before if they were there in the last 12 chapters.

**Play Protect** accepts the app since it no longer installs its own updates. Never bring back `REQUEST_INSTALL_PACKAGES`; ask the user to try any new permission with a pre-release first. **Developer verification** starts worldwide in 2027 for installs outside Play: free for up to 50 devices, otherwise $25 and ID.

**Waiting on the user:** the test on a real iPhone; a backup of `~/.config/bookbuddy-signing`; trademark and castatlas.app not checked or bought.

## Where things are

- Pushing `main` publishes the website. Work happens on `feat/character-map`.
- Goal, in the user's words: accurate tracking of locations and events for characters in complex stories (Lord of the Rings, The Expanse, Malazan, Wheel of Time, Game of Thrones), free, for people who fall asleep, forget, and have kids.
- Touch and portrait only. No map images. No users yet, so old saved books don't matter.
- `CLAUDE.md` explains how each part works. `/map-preview` on the dev server shows the map with an invented story.

## What was tried on real books (Gemini free tier)

| Book | Read | Result |
|---|---|---|
| The Lord of the Rings | all 62 chapters | The Fellowship is followed correctly through Moria, the split, both wars and the Grey Havens. Strider became Aragorn without a duplicate. |
| Gardens of the Moon | first 7 chapters | Paran, the Bridgeburners and the Darujhistan cast are each followed. The city's districts nest correctly. |
| Leviathan Wakes | all 57 chapters | Holden's crew and Miller are followed separately, stop by stop. Rooms on different ships stay apart. |
| The Eye of the World | all 54 chapters | All groups are followed after they split at Shadar Logoth, to the Blight and Fal Dara. |
| A Game of Thrones | all 73 chapters | About 200 people, across Winterfell, the Wall, King's Landing, the Vale, Riverrun and the Dothraki. |

These were judged by reading the results, not against an answer key. `eval/README.md` has the scores.

Fixed on 2026-12-30 after those readings: chapters named only in capitals, the map opening on the wrong place, places people are in but the model didn't list, unnamed parents matched by a word like "and", chapter titles taken for places, "castle" joined to Castle Black, and arcs with a copied status or the same person twice.

## Known mistakes

- **The model's own knowledge of a series** can slip in as an alias. `lib/unproven-names.ts` stops the cases code can prove. A true name used only in a later chapter can be listed as a second person (Gríma and Wormtongue).
- **An early wrong parent sticks.** "house of Elrond" went inside Hobbiton and stayed there, because a fixed place only gets more exact parents. Letting later chapters outvote it wouldn't help: in three saved readings they almost never named another parent. The reader can move it by hand.
- **Two unnamed places with the same name** ("castle", "inn") in different chapters are one place. So is a bare "bridge" with no ship named.
- **Father and son with one surname.** "Sandyman" and "Ted Sandyman" can be joined.
- **A building that moves** takes along people who were left behind: Aunt Em goes to Oz with the house.
- **Regions lose some right parents**, because a region now has to be mentioned near its parent.
- **People who are only history** get entries too, such as Aegon the Fortunate, with no location.
- **Very short chapters** cost one request each.

## Android

- Builds need `JAVA_HOME=~/.jdks/temurin-21` and `ANDROID_HOME=~/Android/Sdk`. Use `bash gradlew`.
- A static build deletes `.next`, which breaks a running dev server. Build in a copy with `NEXT_PUBLIC_CAPACITOR=true NEXT_PUBLIC_MOBILE=true npx next build --webpack`, copy `out/` back, then `npx cap sync android`. The web part built without errors this way on 2026-12-30.
- The emulator `dev_api34` runs the app. Wait about 8 seconds after launch before tapping.
- Install on the phone with `adb install -r`, ask first, and never uninstall: that deletes the reader's books.
- **Signing.** Cast Atlas is signed only with the user's key in `~/.config/bookbuddy-signing` on this computer (never in the repository; the user was asked to back it up). `scripts/sign-release.sh` builds and signs. BookBuddy (up to v0.0.27) is another app to Android: Cast Atlas installs beside it, and books move with Export.
- A release: bump `package.json`, build the web part as above, `scripts/sign-release.sh`, and attach it as `app-release.apk`. The app offers each release to readers, so test an update before publishing: a broken one reaches everybody. Losing the key means nobody can update.
