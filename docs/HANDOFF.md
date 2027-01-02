# Handoff: character map

Written 2026-12-30. Delete this file once the work below is done.

## START HERE (2027-01-02, 01:00 Pacific)

**The goal, in the user's words:** "simple and reliable", "reliability and accuracy". General engine improvements matter more than polishing single books. The library is analyzed again once the engine stops improving. Always write this handoff before the last 5% of context, then stop.

**State:** everything is public: the website and library (`main`) and Android 0.1.12, with all nine books of The Expanse. Publishing needs the user's OK each time. To try a release with the real library, push `main` first, open a book from the Library tab on the emulator, then publish the app. When building for Android with `next build` directly, delete `sw.js`, `manifest.json`, `_pwa-meta.html`, `library.json` and `workbox-*` from `out/` before `cap sync`, and compare the file list with the last release.

**New today:** the app is called Cast Atlas (repository, site `/cast-atlas/`, Android ID `app.castatlas`; local folders keep the old name). No spoilers past the bookmark, and none before starting. Three tabs (Map, Chapter, Look up), one chapter bar, one chapter list, "Do you remember this?" to stop partway through a chapter. Exports say model and date, and the library asks for books made with a better model. `CLAUDE.md` explains each.

**Done in the night of 12-31:**
- Read with Gemini 3.5: Bobiverse chapters 5 to 35, The Great Hunt (all), Gardens of the Moon 10 to 40 (**held out: measure on it, never write rules from its mistakes**). All three are in `bench/`, so `bench.sh` replays nine books. `TREE=<folder> bench.sh <label>` tries the rules of another copy; `names.py <old> <new>` lists places that changed; `generic.py` finds unnamed places used again, `view.py <reading> [from to]` prints the place tree and who was where, `one.sh` replays one book, `deaths.py` lists deaths with weak support, `try-deaths.mts` asks about them, `parseany.mts` turns a book file into chapters. `readany.mts` leaves out the request for moments.
- Fixed: doubled words in room names, remarks as nicknames, and an unnamed house or camp taken for the one in an earlier town.
- Tried and dropped: keeping a known room out of a new ship unless the quote names one of them. It took Bobiverse's training room off Heaven-1, but then Bob seemed to be on Earth in chapters 17 to 21.
- Moments ("Do you remember this?") are a request of their own. In the chapter request, 40 people were missing in 40 chapters instead of 21, and 48% instead of 54% had the same place as recorded. That is not proven (7 chapters worse, 6 better), but it wasn't worth the risk. **The cost: a chapter takes two requests, so a free day is good for about 200 chapters, and a few seconds longer.**

Two requests per chapter: the user said yes on 12-31, because people read chapter by chapter. More requests are fine if they make it more accurate.

Two requests per chapter: the user said yes on 12-31, because people read chapter by chapter. More requests are fine if they make it more accurate. **The app is for complex stories; simple ones don't matter.**

**Dungeon Crawler Carl** (`test_books/`, chapters in `txt/carlall.json`, readings `carl*-state.json`): all chapters of the seven books are found. Every floor is a new world with its own safe rooms and boss rooms, and at first Carl was back on Floor 1 from chapter 30 on. Fixed since:
- Place names take the book's capitals, so "Main hallway" isn't a certain place and "fal dara keep" is one. That also fixed Bobiverse's training room and Fal Dara's hall.
- Numbered levels: "Floor 3" is the "third floor", never "Floor 13". Rooms of a level that the main characters have left aren't offered or matched.
- A second look at deaths (`lib/confirm-deaths.ts`), one small request when someone known dies.
- Copyright pages between the books of one file aren't chapters.

Tried and dropped: naming hills, forests and villages after what they are in, as for houses. It listed the forbidden forest twice.

**NOW (the user, 1-1): finish The Expanse (all nine novels), then The Wheel of Time (14), "to practice"; when both feel really good, Malazan, "the hardest".** One book at a time, each checked and corrected before the next builds on it. In `~/.cache/bookbuddy-work`:
- `txt/exp3.json` to `exp9.json` are Abaddon's Gate to Leviathan Falls (chapters 125-179, 191-254, 261-313, 322-376, 384-437, 446-498, 503-558; no novellas: most people read only the novels).
- `python3 seed.py <corrected state> <next name>`, then `setsid nohup ./series.sh <name> <first> <last> > <name>.log &` reads it and waits for midnight Pacific at the daily limit. It uses the rules in `moments-tree/lib`: copy `lib` there before a new book.
- **Check with `python3 flags.py <name>-state.json txt/<name>.json <from> <to>` first** (2,000 tokens a book instead of 25,000): people who act but aren't listed, places the chapter doesn't name, jumps, deaths, ships in port, storylines left open. On Abaddon's Gate it found nearly everything a full reading did. Then read the flagged chapters and a few others with the next one.
- `python3 review.py <name>-state.json txt/<name>.json <from> <to> 60` prints each chapter's first and last words beside who is where. Corrections go in `fix_<name>.py` (see `fixlib.py`, `fix_exp3.py`), which writes `<name>-fixed.json`, the seed for the next.
- Done: Abaddon's Gate (`exp3-fixed.json`), Cibola Burn (`exp4`), Nemesis Games (`exp5`), Babylon's Ashes (`exp6`), Persepolis Rising (`exp7`), Tiamat's Wrath (`exp8`), Leviathan Falls (`exp9`). **All nine are done** and joined with `joinseries.py` (it takes files that hold several books), in `books/` on the branch, not published.
- Rules fixed on the way: people with two-letter names (Michio Pa) were never seen in a chapter. "Josep" and "Father Joseph" were one person (one letter off is a slip only if neither has a title the other lacks), and "system" or "new" alone counted as naming the "New Terra system".
- Names stay as the reader knows them (Jim, not James Holden), and a chapter's people are called what the list calls them (`knownNames`). Newcomers taken for minor people of earlier books are told apart if the chapter never names the old one (Josie, Captain Chou) or the old one is dead (Kelly). Not if both are alive and share a name: in `exp7` Santiago Singh, Singh's wife Natalia and Secretary-General Li were split by hand (`fix_exp7.py`), and Emily Santos-Baca was never listed. Names that differ only by accents between two books are one name (`accentsAsKnown`). **Not solved:** Tiamat's Wrath hides until the end of 474 that Timothy is Amos, but Amos had "Timothy" as an alias since Nemesis Games, so the map gave it away from 460. `fix_exp8.py` keeps them apart; code can't tell a hidden identity from a nickname yet. Whoever comes back under an old alias in The Wheel of Time or Malazan needs the same look.

**0.1.12 is published (1-2).** Tried on the emulator: the update kept all books, and the nine-book file replaced the two-book one and kept the reader's place. Opening it at book nine took 6 seconds there and now takes 3 (names are normalised once, `remembered` in `lib/names.ts`). What is left is mostly the map being built twice: once in a default shape and again when the screen's is known.

**The Wheel of Time is being read.** Same steps as for The Expanse, in `~/.cache/bookbuddy-work`:
- `txt/wot3.json` to `wot14.json` are The Dragon Reborn to A Memory of Light (chapters 150-206, 209-266, 269-325, 329-385, 388-429, 434-465, 469-504, 507-538, 541-579, 585-636, 640-698, 701-751). New Spring is left out: it is a prequel.
- The Great Hunt is corrected again (`fix_wot2.py`, `wot2-fixed.json`): Ingtar, Bornhald's hills, Aginor, Basil Gill. The library still has the older copy, so join from `wot2-fixed.json`.
- **The Dragon Reborn is read and corrected** (`fix_wot3.py`, `wot3-fixed.json`). So is The Shadow Rising (`fix_wot4.py`, `wot4-fixed.json`). The Fires of Heaven started on 1-2 at 01:20: `series.sh wot5 269 325`, state `wot5-state.json`. A book takes 5 to 20 minutes, and about three a day fit into the free requests.
- Before the corrections run `unlisted.py <state> <from> <to>`: those places go in `PLACES`. New in `fixlib.py`: `SPLIT` (an unnamed inn or camp taken for one in another town) `KEEP` (people who are only mentioned or dreamed of), `MERGE` (two entries the reader now knows are one: Selene is Lanfear from 217) and `PLACEAKA`.
- Fixed in the rules: a village near a border isn't in the country behind it, and "Bran al'Vere" is "Bran al’Vere" whichever apostrophe the model writes. Looked at, no rule: a town put in the forest or desert the chapter is about (Tear in the Aiel Waste). Of six such parents four were right.
- The mistake seen most: with several groups in a chapter, the model uses one group's known stable, inn or street for the other's. It writes the wrong name itself. Rules against that did more harm than good before, see "Tried and dropped".
- **Old aliases (Timothy): no rule.** In 11 readings it would fire 14 times and be right twice, and each mistake splits a main character in two. `flags.py` now says "a secret?" instead: check those by hand.

**Faster checks:** `release-build.sh` builds the website and the signed app side by side in under a minute, and `webkit/all.sh <site> <out>` runs all phone-size checks at once in 70 seconds. `moments.js` and `events.js` are expected to fail (see below); `shared.js` checks the same feature. `series.js` and `shared.js` can't read version 4 files: give them Dune.

**Library and first book (1-1, public: website and Android 0.1.11).** The user: "users shouldnt have to have a github account", "free tier for everyone including me", "readers we are targeting, not devs. Mostly tired parents", "ideally im really the only one doing github stuff". `CLAUDE.md` ("Shared library") explains it: nothing of the reader's is replaced without asking, new readers start in the library, and sharing and problem reports go through a free Cloudflare Worker that a workflow empties every three hours. Tried for real: a book from the live site became a pull request, a report from the Android app an issue. Both were closed.
- **Start each session with what readers sent:** `gh issue list --label "book request" --json number,title,comments`, `gh issue list --label "book problem"` and `gh pr list`. The user wants them picked up during development. Adding a book needs its file from the user.
- After changing `server/library-inbox/worker.js`, run `scripts/setup-inbox.sh` again. It also makes a new key.
- GitHub stops the schedule after 60 days without a commit.
- The Cloudflare login on this computer may have to be renewed with `npx wrangler login`.

Checks: `webkit/libserve.mjs <out folder>` serves a build at :8931 and the real Worker code in memory at :8932 (build with `NEXT_PUBLIC_LIBRARY_INBOX=http://127.0.0.1:8932`), and `library.js <out dir>` tries everything above in 10 seconds. `moments.js` and `events.js` fail since before this: they expect sentences of an older reading of Caliban's War. `live-share.js` does it on the live site; close the pull request it makes. Not tried: a real iPhone.

Ideas: when somebody opens a file of a book the library has, offer the library's before asking for a key.

**Accuracy round (1-1, public in 0.1.9).** The user: "keep iterating on accuracy as long as you can without my input", "these apply to parsing any book". Publishing still needs the OK.
- **Answer key:** `cal-key.py <state> -v` scores who is where at the end of each chapter of Caliban's War, whatever places are called, made from the text. The published copy, corrected by hand, has 79%; a new reading 81%; with the rules below replayed 86%. Use it, not the old copy, as the truth. `moves.py <state> <book> <from> <to>` prints paths beside the sentences where people move.
- **New rules:** `lib/last-scene.ts` (a question about the last scene when somebody is listed apart, in 1 of 8 chapters), `keepTalkedAbout` (the last known place instead of "Unknown" for people who don't act in the chapter), `reportedDead`, `setSail` with the chapter's text (a ship that "took off"), `relevantPlaces` (a place is offered for its own words), `isFirstPerson` for the present tense, chapters called "ONE", and `RefusedError` (Google's filter refuses chapter 7 of Caliban's War every time; for the library it is added by hand, from `cal18-read1.json` index 72).
- **Tried and dropped:** taking a scene out of a known place the chapter doesn't name (mostly right places: Rocinante, Privet Drive); a rule for voices on a radio (most are in the room by the end); asking who is where in every chapter (171 instead of about 172 of 196, for one more request each); counting people as present only by a name of their own (no change).
- **Storage and retrieval, a graph?** Looked into for the user. The snapshots already are one: people, places inside places, relationships, chapter by chapter, and `relevantPlaces` walks it. What the AI needs was nearly always offered (137 of 138); the trouble was too much else. So better filtering helps (57 to 64 of 72 in a live test on 20 chapters) and a graph database or embeddings wouldn't. The `entity-graph` store in IndexedDB is written after every chapter and never read (`retrieveContext` has no caller): remove it, with the user's OK.
- **Never tuned on:** Dark Matter (`dark1`, `dark2`), until the two fixes it led to (present tense, "ONE"). Take another unknown book next, such as Salammbô from `eval/chapters/cache`. Sanderson's folder is empty.
- **Caliban's War is done** (`cal19-read1.json`, then `fixcal19.py`): 90% right by the key from the machine alone, against 82% for the published copy, and corrected by hand since. `fixlw2.py` marks the crews of the Canterbury and the Donnager as dead. The Expanse on the branch has both, all with 3.5.
- **`lib/spelling.ts`:** new places are spelled as the chapter spells them ("gallery" for the galley, "Amirlyn").
- **Salammbô** (`salam`), never tuned on: all deaths right, nobody doubled, the armies followed.
- **Harry Potter** was read again (`hp20`) and compared (`cmpbook.py <state> <first> <library file>`): not better than the library's copy, which is 13 of 17 chapters from 3.5 and corrected by hand. Kept as it is. It did show that rooms ended up in "Hogwarts castle exterior": `buildingsNotOutsides`.
- **Next ideas:** an answer key for Leviathan Wakes and for Dune Messiah's chapter ends, in the way of `cal-key.py`; The Dragon Reborn or Abaddon's Gate for the library; people aboard a ship that is destroyed (only the captain was marked dead on the Canterbury).

**Series (12-31, evening, public in 0.1.8):**
- The title opens a choice of books (`BookPicker`, `lib/focus-books.ts`; `webkit/series.js` checks it).
- The library holds one file per series: Dune Chronicles (Dune and Dune Messiah), The Wheel of Time, The Expanse. `joinbooks.py <out> <series> <book1> <book2>` joins finished books that were read one after the other. The single files are in `single/` of the tools folder, for the checks that want Caliban's War.
- Dune and Dune Messiah were read again with 3.5 as one story (`dune18-read1.json`, `dune18-read2.json`) and corrected by hand: `fixdune18.py`, then `fixmessiah.py`, give `dunes.json`. Messiah's chapters have no names, so we number them. The next books are in `txt/dune.json` too; go on from `dunes.json`.
- New rules: `reportedDead` (deaths the model forgets), no planet on a planet, and no untitled introduction as chapter 1.
- Caliban's War is the last book of the library made with the weaker 3.1: read it again next.

**Next, in this order:**
1. **Moments for the library: done** for all seven books, on `feat/character-map` and `main`. `libmoments.sh` asks for them directly, one request per chapter, with the people and places of the corrected copies, and goes on where it stopped. `webkit/shared.js <out> <book> <index>` tries them in the app. `spoil.js` only knows Caliban's War; `spoil-hunt.js` is the one for The Great Hunt. The Great Hunt is the eighth (`hunt17-fixed.json`, three details corrected by hand); next would be The Dragon Reborn, whose chapters are in `txt/hunt.json` too.
2. Dungeon Crawler Carl: **all seven books are read.** `carl14-state.json` to index 263, `carl15` to 341, `carl16` to 347, `carl18` from 358 to 457 (book 7, all with 3.5). Carl stays on the ninth floor through book 7. Three dead people come back: Prince Stalwart was marked dead too early (296, book 6, he growls on right after the arrow), Miriam Dom is alive in a look back (390) and stays so, and Commander Stockade is eaten in 309 but is there in 380 in the book's own text. `findDoubtful` asks the reader about all three. A look back in time isn't handled otherwise. Long readings once used up the memory: start a new state file from the last snapshots, and empty the text of chapters already read, as `carl18` does, with `NODE_OPTIONS=--max-old-space-size=400`. `wrongs.py <old> <new>` shows only real changes of place between two bench runs. Small mistakes: a rescue train taken for another line's (119 to 121), and "dungeon floor 6 stairwell room on the seventh floor" (263).
3. Still wrong in The Great Hunt: an unnamed "hollow" or "hills" with no named place around it, and Fal Dara inside the Blight.
4. Analyze the library again, starting with Dune and The Expanse. Shared books only have moments once they are read again.

The Gemini key has belonged to a dedicated Google account since the evening of 1-1: the user is moving all projects there, away from personal accounts. Stay on it, and wait for midnight Pacific at the daily limit. Don't suggest cycling keys.

**Tools** (`~/.cache/bookbuddy-work`, not in the repository because they hold book text): `bench.sh` replays all recorded books with today's rules in seconds, without requests. `sample.py`, `leftover.py`, `ships.py`, `dropped.mts` look for kinds of mistakes, `fixbook.py`, `fixlw.py`, `fixcal.py` hold corrections by hand, `label.py` finds which model made a chapter, `publish1.mts` exports a book. A prompt change can't be replayed. Runs differ a lot, so compare chapter 1 too, where the prompt may be the same. The labelled books are in `eval/README.md`.

**Checks at phone size** (`~/.cache/bookbuddy-work/webkit`, after building into a folder served at :8931, base path `/cast-atlas`): `spoil.js` looks for later names on every screen, `first.js` a book that was not started, `moments.js` stopping partway, `flow.js` the chapter list, `bar.js` the chapter bar, `read.js` reading with faked replies, `lists.js` the Chapter and Look up tabs, `panel.js` that nothing covers the map and its text opens the details. `read.js` needs `tiny.txt` in its output folder; a copy is beside it. `labels.js` needs a chapter to start from, such as "Chapter 30". `labels.js` pages back through a book and counts names of occupied places that are cut off (0 in five books on 12-30); `labels-sim.mts` counts them over all chapters of all books without a browser (needs a copy of `lib/` beside it). `events.js` checks chapters with events; it needs a book export with `moments` in Chapter 10 of Caliban's War (index 10). Run all after any change to `app/page.tsx`: spoilers were found there twice.

**A lost database:** once, on the emulator, the browser engine found its database corrupted and threw all books away. Ten kills, two updates and a power cut didn't repeat it; the emulator had been restored from snapshots many times. The app now says so and lists what is left (`unreadable.js` checks it), and saves with `durability: 'strict'`. Since 0.1.6 Android keeps a second copy; the website has none. Shut the emulator down with `adb shell reboot -p`, never `adb emu kill`.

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
