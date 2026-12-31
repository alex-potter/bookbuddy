# Accuracy test

Runs Cast Atlas's real analysis on 13 public-domain chapters and scores the result against a hand-labelled answer key.

```bash
npm run eval -- --model qwen3.5:4b                       # all books, Ollama
npm run eval -- --provider gemini                        # Gemini's default model, key from .env.local
npm run eval -- --model qwen3.5:4b --verify              # with fact checking (lib/claims.ts)
npm run eval -- --model qwen3.5:4b --from <file>         # fact-check a saved run, without re-analyzing
npm run eval -- --rescore eval/results/<file>.json       # rescore after editing labels
```

Other options: `--book treasure-island|wizard-of-oz|secret-garden|eighty-days`, `--url`, `--context`, `--verbose`. Results are saved in `eval/results/` (not committed).

## Trying rules without requests

Each run saves the model's replies. `npm run eval -- --replay eval/results/<file>.json` (repeat for several files) scores today's rules on those same replies, so any difference comes from the code. A change to a prompt still needs new runs.

## Whole books

Four short books say little about long ones. `npm run eval:books -- <reading.json> [corrected.castatlas] [--verbose]` counts faults that need no answer key (loose rooms, places listed twice, people in places that aren't listed), and compares whereabouts chapter by chapter with a corrected copy from `books/`. That copy began as a reading too, so a difference is a place to look, not always a mistake. `npm run eval:books:replay -- <reading.json> <replies.jsonl> <book.json> <out.json>` reads a whole book again from recorded replies in seconds. The readings and replies aren't in the repository, because they hold text from the books.

| 2026-12-30, same replies | Dune | Caliban's War | Harry Potter 1 |
|---|---|---|---|
| Loose rooms, before and after accepting quotes from memory | 8, 2 | 1, 0 | 2, 0 |
| In a different place than the corrected copy | 17%, 11% | 14%, 10% | 0%, 0% |

Harry Potter's corrected copy was made from this same reading, so its 0% proves nothing.

## Held-out books

Don't adjust prompts or code to fix mistakes seen in *The Secret Garden* or *Around the World in Eighty Days*. The second is the cleaner test, since raw errors from the first have been read. Tune on the other two books, then use these to check that the improvement carries over to text it wasn't tuned on.

`--from` is quicker than `--verify`, but each chapter's analysis was made without the checked results of the chapter before. Use `--verify` for final comparisons.

## Results so far

The server path was removed on 2026-12-29, and all analysis now takes the browser path. Server scores are kept for comparison; the local model hasn't been scored on the browser path since the merge fix.

`qwen3.5:4b`, server path, one run each, 2026-12-29. Precision / recall:

| Book | No fact check | Same results, fact-checked (`--from`) | Full run (`--verify`) |
|---|---|---|---|
| Wizard of Oz (tuned on) | 81 / 85 | 87 / 84 | 89 / 86 |
| Treasure Island (tuned on) | 86 / 88 | 96 / 91 | 93 / 83 |
| The Secret Garden (held out) | 93 / 86 | 94 / 82 | 90 / 84 |

The gain didn't carry over to the held-out book, so fact checking stays off by default. In full runs, some characters ended up with someone else's name as an alias, and in Treasure Island the captain was folded into Jim's father. Many quotes are real but don't support the answer.

### Gemini free tier

`gemini-3.5-flash-lite`, no fact check, 2026-12-29. Precision / recall:

| Book | Server path (one run) | Browser path, two runs, after the merge fix |
|---|---|---|
| Wizard of Oz (tuned on) | 100 / 92 | 96 / 95, 100 / 92 |
| Treasure Island (tuned on) | 100 / 82 | 100 / 78, 100 / 78 |
| The Secret Garden (held out) | 86 / 84 | 94 / 84, 94 / 87 |

Before the merge fix, the browser path combined different people who shared a word in their names. Over two runs of the held-out book the fix went from 103 right, 14 wrong, 36 missed to 128, 8, 20.

### Place rules

Same model, 2026-12-30, with the final `PLACE_RULES`. Totals are over the runs shown; precision and recall are given for each run.

| Book | Runs | Precision / recall | `inside` right, wrong, missed | `linked` right, wrong |
|---|---|---|---|---|
| Treasure Island (tuned on) | 2 | 100 / 84, 100 / 78 | 6, 0, 12 | 21, 0 |
| Wizard of Oz (tuned on) | 2 | 97 / 92, 97 / 89 | 9, 0, 9 | 33, 3 |
| Eighty Days (held out), before | 1 | 92 / 86 | 0, 0, 15 | 9, 13 |
| Eighty Days (held out), after | 2 | 93 / 91, 93 / 91 | 16, 0, 14 | 44, 0 |
| The Secret Garden (held out), before | 3 | 98 / 78, 94 / 84, 93 / 79 | 0, 0, 27 | 39, 17 |
| The Secret Garden (held out), after | 3 | 98 / 72, 96 / 73, 98 / 78 | 0, 2, 27 | 21, 24 |

The gain carried over to Eighty Days but not to The Secret Garden, where fewer characters were linked to a place and recall was about 6 points lower. Its "before" runs used the older code (3068dd7) on the same day, because scores for that book vary a lot from run to run.

### Stops within a chapter

Two runs per book, 2026-12-30, after adding `stops` to the chapter request. The labels were written before the first run. Precision and recall leave out `inside`, `linked` and `stops`.

| Book | Precision / recall | `stops` right, wrong, missed | `inside` right, wrong, missed | `linked` right, wrong |
|---|---|---|---|---|
| Treasure Island (tuned on) | 94 / 79, 100 / 78 | 11, 0, 10 | 8, 0, 10 | 20, 0 |
| Wizard of Oz (tuned on) | 100 / 97, 97 / 95 | 14, 0, 18 | 6, 4, 12 | 37, 1 |
| Eighty Days (held out) | 94 / 92, 90 / 92 | 23, 0, 1 | 16, 0, 14 | 40, 0 |
| The Secret Garden (held out) | 92 / 74, 89 / 76 | 31, 0, 3 | 4, 2, 14 | 27, 0 |

Stops didn't lower recall, and in The Secret Garden every character with a location is now linked to a listed place. Precision there fell from about 97 to 91. The four wrong `inside` answers in Oz are one mistake: the house stays in Kansas after the cyclone has carried it off.

### Checking replies for missing people

Four runs per book, 2026-12-30, while the checks in `lib/missing-people.ts` and `lib/talked-about.ts` were being added, so not all runs used the same code.

| Book | Precision | Recall |
|---|---|---|
| Treasure Island (tuned on) | 100, 100, 100, 100 | 89, 81, 78, 78 |
| Wizard of Oz (tuned on) | 97, 97, 96, 93 | 89, 88, 96, 78 |
| Eighty Days (held out) | 94, 97, 94, 97 | 92, 95, 93, 95 |
| The Secret Garden (held out) | 85, 95, 98, 95 | 76, 76, 69, 77 |

The point is the bad runs. Without the check, the same code gave The Secret Garden 83, 58 and 46% recall: now and then the model lists one or two people and stops. With it, the lowest is 69%. The cause was found by reading those Secret Garden runs, so that book is no longer a clean test of this check; Eighty Days still is, but it never had the problem.

In all four books, no run listed a place as a stop that was only talked about.

### Listing the places people are in

Two runs per book on each side, 2026-12-30. "After" adds the place fixes made that day: listing where people end up, stricter unnamed parents, and no chapter titles as places. The second "after" run also had the arc member fix. Places joined by a shared word ("castle" and "Castle Black") were separated around the time it started, so that may not be covered.

| Book | Precision / recall before | After | `inside` right, wrong before | After | `stops` right, wrong before | After |
|---|---|---|---|---|---|---|
| Treasure Island (tuned on) | 100 / 86, 100 / 79 | 97 / 82, 100 / 86 | 8, 0 | 8, 0 | 10, 0 | 8, 0 |
| Wizard of Oz (tuned on) | 97 / 95, 92 / 93 | 92 / 86, 91 / 95 | 5, 4 | 8, 2 | 15, 0 | 7, 0 |
| Eighty Days (held out) | 93 / 89, 92 / 90 | 100 / 88, 97 / 95 | 8, 1 | 14, 0 | 18, 0 | 23, 0 |
| The Secret Garden (held out) | 89 / 74, 90 / 80 | 95 / 76, 88 / 92 | 3, 0 | 3, 0 | 28, 0 | 29, 2 |

The drop in `stops` for Oz was chance: in three more runs of each version side by side, the old code got 8, 8 and 3 right and the new code 10, 4 and 9. These short books rarely show what was fixed. In three saved readings of long series, people in places missing from the list went from 69 of 706 to 11.

Not scored: the arc prompts.

### The backup model

`gemini-3.1-flash-lite`, which the app switches to when the main model's free day is used up. Two runs, 2026-12-30.

| Book | Precision / recall | `inside` right, wrong, missed | `stops` right, wrong, missed |
|---|---|---|---|
| Treasure Island (tuned on) | 93 / 96, 92 / 97 | 1, 0, 17 | 2, 0, 28 |
| Wizard of Oz (tuned on) | 88 / 77, 100 / 94 | 5, 2, 13 | 14, 3, 18 |
| Eighty Days (held out) | 92 / 91, 93 / 95 | 6, 0, 24 | 24, 2, 0 |
| The Secret Garden (held out) | 94 / 91, 93 / 85 | 3, 0, 15 | 22, 0, 12 |

It finds as many people and facts as the main model, but leaves more places unplaced and misses more stops.

Tried and dropped:

- **More thinking** (`medium` or `high`; the default is `minimal`): more than twice as many wrong answers on the tuning books.
- **Prompt rules asking for unnamed people:** better on the tuning books, no better on the held-out one.
- **`gemini-3.8-flash`:** only 20 free requests a day, and it answered nothing but 503s and timeouts.

The free limits for Flash-Lite are 15 requests a minute and 500 a day. The app makes two requests per chapter, more if it is very long, and `npm run eval` leaves out the one for moments; the server path makes 5 or 6.

## Chapters from messy books

```bash
npm run eval:chapters:download    # 44 public-domain books, once
npm run eval:chapters             # half a minute, no AI
npm run eval:chapters -- --show   # what went wrong, for the books to work on
```

It takes clean books whose chapters are known, damages them in 12 ways real files are broken, and checks whether nearly every chapter is still found, with hardly any extra. The books are split in two: fix what `--show` prints for the first half, and only look at the totals of the held-out half.

| 2026-12-30 | To work on | Held out |
|---|---|---|
| Before `lib/find-chapters.ts` | 55% | 48% |
| After | 92% | 78% |

Each kind of damage counts the same, so this isn't how often readers meet a bad file. "Good file" doesn't reach 100% on the held-out half, partly because some books have sections that could count as chapters. The warnings catch few of the bad results that remain (10 of 79), since those look plausible: usually sections taken for chapters.

## Reading the score

- **Precision:** of the claims it made, how many were right. Falls with invented characters, duplicates, wrong merges, and wrong statuses or locations.
- **Recall:** of the facts it should have given, how many it got right. "Unknown" counts as missed, not wrong.
- **inside:** whether each place is recorded inside the right bigger place. A place left unplaced counts as missed, not wrong.
- **linked:** whether each character's location is a place on the list. This and `inside` are left out of the totals, so those stay comparable with older runs.
- **stops:** whether each labelled place someone goes through is in their list, in order. Only a place that is just talked about counts as wrong. Left out of the totals too.
- **outside-knowledge:** it used a name the reader hasn't met yet, so it came from the model's memory of the book.

Read the raw results too: the scorer only knows the mistakes the answer key anticipates. Descriptions, events and summaries are only checked for outside knowledge, because their wording can't be compared automatically. All four books are famous, so models may do better here than on an obscure one. Thirteen chapters is a small sample: treat differences of a few points as noise, and repeat runs before drawing conclusions.

## Answer keys

`fixtures/<book>/labels.json` records what a reader knows after each chapter. Every graded status and location has a quote from the text; `npm test` checks that the quotes exist. In each chapter:

- `status`: any listed value is accepted
- `location`: accepted if the answer contains any listed word; left out when the text doesn't settle it
- `notLocation`, `not`: words that make a location or relationship wrong
- `nested`: containment it should record, with a quote; `a|b` accepts either place
- `inside`: everything each place really is inside. On a chapter, it replaces the book's entry for a place that moved
- `stops`: the places someone goes through, in order; any of the listed words is right
- `notStops`: places those people only talk about or remember
- `optional`: unnamed or background characters, graded if listed but not required
- `forbidden`: names that haven't appeared yet

`names` lists what each character may be called. In `placeNames` and `ignoredPlaces`, an entry starting with `~` is a pattern, because rooms and houses have no fixed name. `ignoredCharacters` and `ignoredPlaces` are real but minor, so they neither help nor hurt.
