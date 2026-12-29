# Accuracy test

Runs BookBuddy's real analysis on six public-domain chapters and scores the result against a hand-labelled answer key.

```bash
npm run eval -- --model qwen3.5:4b                       # both books, Ollama
npm run eval -- --model qwen3.5:4b --path client         # browser/Android code path
GEMINI_API_KEY=... npm run eval -- --provider gemini     # Gemini's default model
npm run eval -- --rescore eval/results/<file>.json       # rescore after editing labels
```

Other options: `--book treasure-island|wizard-of-oz`, `--url`, `--context`, `--verbose`. Results are saved in `eval/results/` (not committed).

## Reading the score

- **Precision:** of the claims it made, how many were right. Falls with invented characters, duplicates, wrong merges, and wrong statuses or locations.
- **Recall:** of the facts it should have given, how many it got right. "Unknown" counts as missed, not wrong.
- **outside-knowledge:** it used a name the reader hasn't met yet, so it came from the model's memory of the book.

Read the raw results too: the scorer only knows the mistakes the answer key anticipates. Descriptions, events and summaries are only checked for outside knowledge, because their wording can't be compared automatically. Both books are famous, so models may do better here than on an obscure one. Six chapters is a small sample: treat differences of a few points as noise, and repeat runs before drawing conclusions.

## Answer keys

`fixtures/<book>/labels.json` records what a reader knows after each chapter. Every graded status and location has a quote from the text; `npm test` checks that the quotes exist. In each chapter:

- `status`: any listed value is accepted
- `location`: accepted if the answer contains any listed word; left out when the text doesn't settle it
- `notLocation`, `not`: words that make a location or relationship wrong
- `optional`: unnamed or background characters, graded if listed but not required
- `forbidden`: names that haven't appeared yet

`names` lists what each character may be called. `ignoredCharacters` and `ignoredPlaces` are real but minor, so they neither help nor hurt.
