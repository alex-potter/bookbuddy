# Handoff: character map

Written 2026-12-30. Delete this file once the work below is done.

## START HERE (session ended 2026-12-30, about 14:00 Pacific, in the middle of this)

Task in progress, asked for by the user: see how the app does with **Harry Potter** (many people and rooms in one huge building) and **Dune** (rooms, cities, planets, space). Both are in `test_books/`. Then add finished books to the library.

**Done and committed on `feat/character-map`, not on `main` and in no release:** commit 1670d51. Rooms people pass through are kept (`addWhereabouts`), "Hogwarts" isn't the Hogwarts Express, a quote's source isn't a chapter name, a Kindle collection's contents list gives its books, and a prompt rule asks for rooms in big buildings. One scoring run was in the normal range (rooms1 in the scratch folder); **run it once more**, since The Secret Garden's recall was 68.

**Read so far, with that code** (states in `~/.cache/bookbuddy-work`):
- `hp-state.json`: The Sorcerer's Stone, complete (17 chapters). Harry's path is right room by room.
- `dune-state.json`: Dune, stopped partway. Places nest well (Arrakis > Arrakeen > government mansion > rooms; Caladan apart).
- `book.sh hp 2 18` and `book.sh dune 10 57` read on from there. Delete a state file to start over. `txt/dune.json` has its chapters renamed by hand to "Chapter 1" to "Chapter 48", as on the book's contents page: don't parse it again without redoing that.

**Bugs found, decided on, not written yet:**
1. **"Mr. Dursley" and "Mrs. Dursley" are merged**, as any married couple would be: `isSameEntity` in `lib/ai-shared.ts` takes the one extra letter for a spelling. Compare the names without titles, and never join two with opposing titles (Mr/Mrs, Lord/Lady, Uncle/Aunt, King/Queen).
2. **Fred and George are merged.** The model lists both but gives each the other's name as an alias. If one reply lists two people, drop aliases that are the other's name, unless the names share a part (Tyrion / Tyrion Lannister). Checked on eight readings: it only affects the twins.
3. **Paul is called "Muad'Dib" from chapter 1**, because of the quote above it (Paul 47 times in the text, Muad'Dib twice). Rule: when two names have nothing in common, keep the one the chapter's text uses most. Strider must still become Aragorn. `mergeDelta` also always takes the longer name; it should only do that when the names share a part.
4. Arc names can end in "[new]" too; only active, resolved and dormant are stripped.
5. Room names are clumsy on the map ("Hogwarts castle grounds unused classroom" inside Hogwarts). Show them without the words their surrounding places already have.
6. Shops in Diagon Alley came back without their street in this run, though an earlier run had it. Check whether the new prompt rule costs parents.

**Then:** fix these with tests, read both books again (they were read with the bugs), run `findDoubtful` on them (`dq.mts <state> <book json>` in the scratch folder), correct by hand, publish with `publish1.mts` into `books/`, and release.

**Free requests:** both Gemini models still answered at 13:30. Don't suggest cycling keys.

**Waiting on GitHub:** the website fixes for iPhones are on `main` but were not live at the end of the session, because GitHub Actions was delayed (runs 52835444606 and 52836971880). When it is live, check with `~/.cache/bookbuddy-work/webkit` (`PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 node live.js`), then **tell the user, who is waiting to test on a real iPhone**: the Home Screen icon, the notch and home bar, picking a file, Export, and whether books survive closing the app.

**Waiting on the user:** whether Play Protect still says "Harmful app blocked" with v0.0.27, and whether they saw it before v0.0.25 (when the updater was added); whether they backed up `~/.config/bookbuddy-signing`.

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
4. **More books for the library.** It has The Lord of the Rings, The Eye of the World, Leviathan Wakes and A Game of Thrones. Each needed a few corrections by hand: people joined because the model gave one of them the other's nickname, rooms in the wrong castle, an inn mistaken for another. Look for those first.

Added on 2026-12-30: Kindle, FB2, HTML and text files (`lib/book-parser.ts`), public books in the Library tab, and an invitation to share a finished book. Kindle files packed with Amazon's HUFF/CDIC compression, and PDFs, are refused with an explanation.

Also added: when the free requests run out, the app switches to a second Gemini model by itself, then offers to wait or to add credit with Google. It was tested with faked replies from Google, not with a real payment. The size of the second model's free allowance isn't known.

**Messy files (2026-12-30):** chapters are now found in several ways and the most plausible is kept, tested on 44 books damaged in 12 ways (`eval/README.md`). Not built yet: asking the AI to sort out chapter titles when the check has doubts.

**Questions for the reader (2026-12-30):** "7 to check" on the map (`lib/doubtful.ts`). On the uncorrected Game of Thrones it asked 7 questions, and 5 were real mistakes. It also found mistakes in the published library books that reading them through had missed. Run it on a book before adding it to the library.

**iPhone (2026-12-30):** checked with WebKit on Linux at iPhone 15 size, with the notch simulated. The user will try it on a real iPhone. To run WebKit here: `~/.cache/bookbuddy-work/webkit/ios.js`.

**Android's "Harmful app blocked" warning:** Google Play Protect shows it when installing, with "Install anyway". The app uses none of the sensitive permissions Google names, so the guesses are the debug key used up to v0.0.26 and, from v0.0.25 on, the permission to install updates. v0.0.27 has a proper key. The user was given a text for an appeal. If the warning stays, try a build without the updater to see whether that is the cause.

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
- **Signing.** From v0.0.27 releases are signed with the user's new key in `~/.config/bookbuddy-signing` on this computer (never in the repository; the user was asked to back it up). `scripts/sign-release.sh` builds and signs. The old debug key vouches for it, so v0.0.23 to v0.0.26 can be updated without uninstalling. v0.0.25 refuses that inside the app, but the file from GitHub installs by hand. v0.0.21 and older used another key and can't be updated.
- A release: bump `package.json`, build the web part as above, `scripts/sign-release.sh`, and attach it as `app-release.apk`. From v0.0.25 on, the app offers each release to readers by itself, so test an update before publishing: a broken one reaches everybody. Losing the key means nobody can update.
