# Contributing to Cast Atlas

Thanks for your interest in contributing!

## Quick Start

```bash
git clone https://github.com/alex-potter/cast-atlas.git
cd cast-atlas
npm install
```

The app calls AI providers straight from the browser. Add your own key in **Settings**; a free Gemini key works, and so does a local Ollama.

Start the dev server:

```bash
npm run dev
```

Open http://localhost:3000.

## Guidelines

- **Focused PRs** — one feature or fix per pull request.
- **Tailwind CSS** — use the existing utility-class style; avoid custom CSS unless necessary.
- **Test with Gemini's free tier** — `gemini-3.5-flash-lite` is the default, so features should work well on it.
- **No spoilers in test data** — use public-domain books for testing when possible.

## Reporting Bugs

Open an issue with:

1. What you expected to happen
2. What actually happened
3. Steps to reproduce
4. Browser and OS
