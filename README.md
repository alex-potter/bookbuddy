<p align="center">
  <a href="https://alex-potter.github.io/cast-atlas/">
    <img src="docs/brand/banner-light.svg" alt="Cast Atlas — know where everyone is in your book" width="100%" />
  </a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-c19024?style=flat&labelColor=2c2319" alt="MIT License"></a>
  <a href="https://alex-potter.github.io/cast-atlas/"><img src="https://img.shields.io/badge/demo-live-4f7579?style=flat&labelColor=2c2319" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/PWA-ready-b5542b?style=flat&labelColor=2c2319" alt="PWA ready">
  <img src="https://img.shields.io/badge/Android-APK-c19024?style=flat&labelColor=2c2319&logo=android&logoColor=faf5e8" alt="Android APK">
</p>

---

## What it does

Drop in an EPUB, tell Cast Atlas how far you've read, and it builds a living dashboard around the book — bounded strictly by what you've actually read.

- **Characters** — relationships, status, current location, recent events
- **Map** — see where every character is, chapter by chapter, on a zoomable map built from the text
- **Arcs** — every plot thread tracked through the chapters, including arcs that span an entire series
- **Timeline** — what happened in each chapter
- **Chat** — ask spoiler-free questions about anything in the read range
- **Bookmarks** — scrub to any past chapter and the dashboard rewinds with you

Anti-spoiler is a first-class concern. The EPUB is parsed in your browser, only text up to your current chapter is sent to the model, the system prompt forbids using outside knowledge of the book, and chapters past your bookmark are blurred until you read past them.

---

## Try it without an EPUB

The fastest way to see Cast Atlas in action is to open a book someone else has already analyzed.

**[Open the live app →](https://alex-potter.github.io/cast-atlas/)**

On the start screen, switch to the **Library** tab. Pick any title — it loads in seconds with the full analysis baked in. Step through the chapters; the dashboard rewinds and fast-forwards with you, no AI key required.

The community library lives in [`books/`](books/) in this repo. To add to it, see [Submit a book](#5-submit-it-back-to-the-library) below.

---

## Bring your own book

Five steps. The first three you do once; the fourth runs in the background.

### 1. Open your book

On the start screen, tap to choose a file. Cast Atlas reads EPUB, Kindle (MOBI, AZW, AZW3), FB2, HTML and plain text, as long as the file isn't copy-protected. It is read entirely in your browser. PDFs aren't supported.

No book at hand? The **Library** tab finds public-domain classics from [Standard Ebooks](https://standardebooks.org/) and opens them with one tap. Files from [Project Gutenberg](https://www.gutenberg.org/) work too.

### 2. Define the book's structure

The first time Cast Atlas opens an EPUB, it shows you the **Book Structure Editor**. EPUBs are messy — every publisher slices them differently — so you tell Cast Atlas:

- Which entries are real **story** chapters
- Which are **front-matter** (cover, copyright, table of contents) or **back-matter** (acknowledgements, appendices, ads)
- For an **omnibus** or boxed set — where each book starts and ends

For most single novels, it auto-detects everything and you just hit **Confirm**. For omnibus editions, drag the dividers so each book covers the right chapter range, then confirm. You only do this once per book.

This step matters: front-matter and back-matter are excluded from analysis, and per-book bounds drive the **series-wide arcs** view.

### 3. Process the book *(recommended: all at once)*

Once the structure is confirmed, switch to the **My Books** tab. Each book has a **+** button that adds it to the **processing queue** — a background runner that crunches every remaining chapter in order.

- Press **+** on a single book, or **+ Queue all unfinished** to batch every saved book
- The queue keeps running while you browse, switch tabs, or leave the page open
- Each chapter is checkpointed — close the tab, come back later, pick up where it stopped

**Why up-front?** The analysis is incremental: each chapter's snapshot builds on the previous one. Doing the whole book ahead means you can:

- Read offline (or on a flight) with the dashboard already populated
- Scrub instantly between any two chapters
- Get the most consistent character and arc tracking, since reconciliation runs across every snapshot at the end

With a fast local model (`qwen2.5:14b` on Ollama) or the Anthropic API, a 30-chapter novel typically finishes in a few minutes.

#### Chapter-by-chapter mode

You can also pick a chapter, hit **Analyze**, and get just that chapter's deltas. This is the mode to use if:

- You're on the **Android app with a Claude / cloud LLM subscription** and prefer to spend tokens chapter-by-chapter as you read, rather than burning a long-running batch up front
- You're sampling a book and not sure you'll finish it
- You want to watch how the analysis evolves as the story unfolds

Both modes share the same on-disk format — switch freely. No analysis is wasted.

### 4. Read the dashboard

As you advance the chapter selector, characters move across the map, new places appear, and arcs extend. Tap any card for the full modal. Use the **search FAB** to jump to any entity globally, or open **Chat** to ask questions ("who is the cloaked figure from chapter 7?") that are answered using only what you've read.

### 5. Submit it back to the library

Finished a book? Share the analysis so other readers can skip steps 1–3.

1. When you reach the end, tap **Share** on the map (or open **My Books** and tap **Share**)
2. Confirm in the dialog
3. Download the generated ZIP and drop it onto the GitHub issue that auto-opens
4. A maintainer turns the issue into a pull request

Behind the scenes, Cast Atlas generates a `.castatlas` file: pure JSON with only the analysis (characters, locations, arcs, snapshots), written in the model's own words. It contains **none of the book's text**.

---

## AI providers

Configure in **Settings**. All providers work in both web and Android builds.

| Provider | Best for |
|---|---|
| **Anthropic** (Claude Haiku / Sonnet / Opus) | Highest quality, fastest cloud option |
| **Ollama** (qwen2.5, llama3.1, gemma3, mistral) | Free, fully local, totally private |
| **OpenAI-compatible** | LM Studio, vLLM, OpenRouter, anything speaking the OpenAI API |
| **Gemini** | Google's API |
| **On-device llama.cpp** *(Android only)* | Runs a quantized GGUF on the phone — no network at all |

The Android build ships a native llama.cpp module. Pick a model in Settings, it downloads on demand, unloads when idle.

---

## Install it

### Web / PWA

The [live site](https://alex-potter.github.io/cast-atlas/) is a full Progressive Web App. Most browsers will offer to install it directly to your home screen / app launcher — works on desktop, Android, and iOS.

### Android APK (sideload)

Prebuilt APKs are published on the [**Releases page**](https://github.com/alex-potter/cast-atlas/releases). Each release attaches `app-release.apk` — grab the one from the [latest release](https://github.com/alex-potter/cast-atlas/releases/latest) and install it manually:

1. On your phone, open the release page and download `app-release.apk`
2. When Android warns about installing from an unknown source, allow it for your browser (**Settings → Apps → *your browser* → Install unknown apps**)
3. Open the downloaded APK and tap **Install**

From version 0.0.25 the app tells you when there is a new version and installs it when you tap **Update**. The first time, Android asks you to allow Cast Atlas to install apps. You can also look yourself under **Settings → Check for updates**.

The APK ships with the on-device llama.cpp engine bundled, so chat can run fully offline once you download a model in **Settings**. Analyzing chapters needs one of the other providers; Gemini's free tier is the default.

---

## Developer setup

```bash
git clone https://github.com/alex-potter/cast-atlas.git
cd cast-atlas
npm install
```

AI calls go straight from the browser to the provider you pick in **Settings**, so there are no server keys to set up. To run the accuracy test (`npm run eval`) with Gemini, put `GEMINI_API_KEY=...` in `.env.local`.

Common scripts:

```bash
npm run dev              # Next.js dev server on localhost:3000
npm run build            # Standard Next.js build (server mode)
npm run build:pwa        # Static export for GitHub Pages
npm run deploy:gh-pages  # Build + push to gh-pages
npm run cap:android      # Build mobile + open Android Studio
```

The mobile build temporarily strips `app/api/` (Capacitor needs a fully static export with no server routes), then restores it.

A short architecture tour lives in [CLAUDE.md](CLAUDE.md). The high-level layout:

```
app/                Next.js App Router (page.tsx is the main UI)
components/         Dashboard, modals, processing queue, library
lib/                EPUB parsing, AI clients, snapshot merge logic, IndexedDB storage
books/              Community-submitted .castatlas files
android/            Capacitor + native llama.cpp module (git submodule)
```

---

## Contributing

PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Book submissions go through the in-app flow described above. Bug reports and ideas live in the [issue tracker](https://github.com/alex-potter/cast-atlas/issues).

## License

[MIT](LICENSE)
