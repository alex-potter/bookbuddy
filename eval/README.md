# Accuracy test

Runs BookBuddy's real analysis on nine public-domain chapters and scores the result against a hand-labelled answer key.

```bash
npm run eval -- --model qwen3.5:4b                       # all books, Ollama
npm run eval -- --model qwen3.5:4b --path client         # browser/Android code path
GEMINI_API_KEY=... npm run eval -- --provider gemini     # Gemini's default model
npm run eval -- --model qwen3.5:4b --verify              # with fact checking (lib/claims.ts)
npm run eval -- --model qwen3.5:4b --from <file>         # fact-check a saved run, without re-analyzing
npm run eval -- --rescore eval/results/<file>.json       # rescore after editing labels
```

Other options: `--book treasure-island|wizard-of-oz|secret-garden`, `--url`, `--context`, `--verbose`. Results are saved in `eval/results/` (not committed).

## Held-out book

Don't adjust prompts or code to fix mistakes seen in *The Secret Garden*. Tune on the other two books, then use this one to check that the improvement carries over to text it wasn't tuned on.

`--from` is quicker than `--verify`, but each chapter's analysis was made without the checked results of the chapter before. Use `--verify` for final comparisons.

## Results so far

`qwen3.5:4b`, server path, one run each, 2026-12-29. Precision / recall:

| Book | No fact check | Same results, fact-checked (`--from`) | Full run (`--verify`) |
|---|---|---|---|
| Wizard of Oz (tuned on) | 81 / 85 | 87 / 84 | 89 / 86 |
| Treasure Island (tuned on) | 86 / 88 | 96 / 91 | 93 / 83 |
| The Secret Garden (held out) | 93 / 86 | 94 / 82 | 90 / 84 |

The gain didn't carry over to the held-out book, so fact checking stays off by default. In full runs, some characters ended up with someone else's name as an alias, and in Treasure Island the captain was folded into Jim's father. Many quotes are real but don't support the answer.

## Reading the score

- **Precision:** of the claims it made, how many were right. Falls with invented characters, duplicates, wrong merges, and wrong statuses or locations.
- **Recall:** of the facts it should have given, how many it got right. "Unknown" counts as missed, not wrong.
- **outside-knowledge:** it used a name the reader hasn't met yet, so it came from the model's memory of the book.

Read the raw results too: the scorer only knows the mistakes the answer key anticipates. Descriptions, events and summaries are only checked for outside knowledge, because their wording can't be compared automatically. All three books are famous, so models may do better here than on an obscure one. Nine chapters is a small sample: treat differences of a few points as noise, and repeat runs before drawing conclusions.

## Answer keys

`fixtures/<book>/labels.json` records what a reader knows after each chapter. Every graded status and location has a quote from the text; `npm test` checks that the quotes exist. In each chapter:

- `status`: any listed value is accepted
- `location`: accepted if the answer contains any listed word; left out when the text doesn't settle it
- `notLocation`, `not`: words that make a location or relationship wrong
- `optional`: unnamed or background characters, graded if listed but not required
- `forbidden`: names that haven't appeared yet

`names` lists what each character may be called. `ignoredCharacters` and `ignoredPlaces` are real but minor, so they neither help nor hurt.
