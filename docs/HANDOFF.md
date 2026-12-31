# Handoff: character map

Written 2026-12-30. Delete this file once the work below is done.

## START HERE (2026-12-30, afternoon)

**The app is now Cast Atlas** (was BookBuddy; chosen by the user). Repository `alex-potter/cast-atlas`, website `/cast-atlas/`, Android ID `app.castatlas`, version 0.1.2, signed with only the new key. The local folder, `~/.cache/bookbuddy-work` and `~/.config/bookbuddy-signing` keep their names.

**The library has seven books.** Caliban's War was read as a continuation of Leviathan Wakes, the first test past book one: the old cast and ships carried over without duplicates. Corrections by hand are in `~/.cache/bookbuddy-work` (`fixbook.py`, `fixlw.py`, `fixcal.py`). `label.py` writes which model really made each chapter: Dune and Caliban's War came from the backup model, Gemini 3.1 Flash-Lite, because the free requests of 3.5 had run out. Rereading them with 3.5 on a fresh day may be better. The scores of that afternoon (`eval/results`) were probably made by 3.1 too.

**The goal now, in the user's words: reliability and accuracy, general improvements over polished single books.** Full series will be analyzed again once the engine stops improving.

**How to work on it:** `~/.cache/bookbuddy-work/bench.sh <label>` replays every recorded book with today's rules and scores it in seconds, without requests (`bench/`, tools described in `eval/README.md`). `sample.py` draws random whereabouts to check against the text, `leftover.py` counts people in places from the book before, `ships.py` traces ports, `dropped.mts` shows parents our checks refused. A change to a prompt needs new runs: judge it by chapter 1 too, where the prompt may be the same, because runs differ a lot.

**Found and fixed that way (2026-12-30):** quotes from memory were refused, ships never left port, old places were offered for new ones, first-person narrators were left out. In v0.1.3.

**Being read:** `night.sh bob 5 35 hunt 94 144 gardens 10 40`, with Gemini 3.5 only; it stops when the day's requests are used up, and the same command goes on from there. The Great Hunt tests fantasy with travelling groups. **Gardens of the Moon is held out: measure on it, never write rules from its mistakes.** The user lets readings use the Gemini key of their Nuvio project, so its daily limit is shared.

**Checks in a phone-sized browser** (`~/.cache/bookbuddy-work/webkit`, after building into a folder served at :8931): `spoil.js` opens Caliban's War at chapter 9 and looks for later names on every screen, `flow.js` tries every action of the Chapters screen, `read.js` reads a made-up book with faked replies, `lists.js` tries the Chapter and Look up tabs, `bar.js` the chapter bar on every tab, `first.js` a shared book that was not started, `moments.js` stopping partway through a chapter. Run them after any change to `app/page.tsx`.

**Moments with events (the user's idea):** "Do you remember this?" only knows arrivals so far. Try asking the model for three to six moments a chapter, in order, each with its place and people, which are easier to recognize. It is a prompt change: compare whereabouts and cast before and after, on several books.

**Then:** sample the new books, fix what is general, run `bench.sh`, release (website and Android), and only after that redo the library books.

**Play Protect** accepts v0.1.1 (the user checked on their phone, 2026-12-30), which is now the latest release. The cause was the app downloading and installing its own updates. Never bring back `REQUEST_INSTALL_PACKAGES`; ask the user to check any new permission with a pre-release first.

**Developer verification:** Google starts requiring it for installs outside Play worldwide in 2027. A free "limited distribution" account covers 50 devices; the full one costs $25 and needs ID.

**Waiting on the user:** the test on a real iPhone (icon, notch, picking a file, Export, books kept after closing); a backup of `~/.config/bookbuddy-signing`; trademarks and castatlas.app weren't checked or bought.

## Where things are

- `main` publishes the public site and has everything up to v0.0.27. `feat/character-map` is ahead with the work above.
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

## Next

1. **On the phone.** v0.0.25 is on GitHub for the user to install over the build from 07:15 on 2026-12-30. On the emulator that update kept the saved books, and opening a Kindle file, Export and Share worked. Not tried on a real phone: Back closing sheets, the screen staying on while analyzing, and how smooth the map is with a long book. A small flaw: "My Books" doesn't show its count right after the app starts.
2. **Later in the long series.** Nothing past one book has been read, so nobody has returned after a whole book away.

3. **Sharing is still clumsy.** The reader needs a GitHub account and has to attach a zip by hand. In the Android app the file goes to Downloads (`SaveFilePlugin.java`), and GitHub opens in the browser. A maintainer then merges the pull request.
4. **More books for the library.** It has The Lord of the Rings, The Eye of the World, Leviathan Wakes, A Game of Thrones, Harry Potter and the Sorcerer's Stone, Dune, and Caliban's War. Each needed a few corrections by hand: people joined because the model gave one of them the other's nickname, rooms in the wrong castle, an inn mistaken for another. Look for those first.

Added on 2026-12-30: Kindle, FB2, HTML and text files (`lib/book-parser.ts`), public books in the Library tab, and an invitation to share a finished book. Kindle files packed with Amazon's HUFF/CDIC compression, and PDFs, are refused with an explanation.

Also added: when the free requests run out, the app switches to a second Gemini model by itself, then offers to wait or to add credit with Google. It was tested with faked replies from Google, not with a real payment. The size of the second model's free allowance isn't known.

**Messy files (2026-12-30):** chapters are now found in several ways and the most plausible is kept, tested on 44 books damaged in 12 ways (`eval/README.md`). Not built yet: asking the AI to sort out chapter titles when the check has doubts.

**Questions for the reader (2026-12-30):** "7 to check" on the map (`lib/doubtful.ts`). On the uncorrected Game of Thrones it asked 7 questions, and 5 were real mistakes. It also found mistakes in the published library books that reading them through had missed. Run it on a book before adding it to the library.

**iPhone (2026-12-30):** checked with WebKit on Linux at iPhone 15 size, with the notch simulated. The user will try it on a real iPhone. To run WebKit here: `~/.cache/bookbuddy-work/webkit/ios.js`.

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
- A release: bump `package.json`, build the web part as above, `scripts/sign-release.sh`, and attach it as `app-release.apk`. From v0.0.25 on, the app offers each release to readers by itself, so test an update before publishing: a broken one reaches everybody. Losing the key means nobody can update.
