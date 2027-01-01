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

Put the book down for a week, or fall asleep halfway through a chapter, and Cast Atlas tells you who everyone is, where they are, and what just happened. It never gives away what comes next.

**[Open Cast Atlas →](https://alex-potter.github.io/cast-atlas/)** It's free, without ads or an account.

## How it works

1. **Pick your book** from the library, and say how far you've read.
2. **See where everyone is** on the map. Tap a person to see who they are.
3. **After each chapter, tap "I've read it"**, and the map catches up with you. Not sure how far you got? It asks what you remember.

Your book isn't in the library? If you have it as a file, such as an EPUB, open that. Google's AI then reads along with you, never past where you are. The app helps you get the free key this needs. Most books bought for Kindle or borrowed in a library app are locked and can't be opened. There are also free classics to start with.

When you finish a book of your own, tap **Share**, and other readers can use your map. None of the book's text is shared.

## Put it on your phone

- **iPhone:** open the [website](https://alex-potter.github.io/cast-atlas/) in Safari, tap Share, then **Add to Home Screen**. Do this before you open your first book.
- **Android:** download `app-release.apk` from the [latest release](https://github.com/alex-potter/cast-atlas/releases/latest) and open it. Android asks once whether your browser may install apps. The app tells you when there is a new version.

## Your privacy

Your books stay on your device. Only chapters you've read are sent to the AI, which may use them to improve its products when you use the free key. In Settings you can choose another AI, or one that runs on your own computer.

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
npm run build:pwa        # Static export for GitHub Pages
npm run deploy:gh-pages  # Build + push to gh-pages
npm run cap:android      # Build mobile + open Android Studio
```

A short architecture tour lives in [CLAUDE.md](CLAUDE.md). The high-level layout:

```
app/                Next.js App Router (page.tsx is the main UI)
components/         Dashboard, modals, processing queue, library
lib/                EPUB parsing, AI clients, snapshot merge logic, IndexedDB storage
books/              The library's .castatlas files
server/             The inbox for shared books and problem reports (Cloudflare, free plan)
android/            Capacitor + native llama.cpp module (git submodule)
```

---

## Contributing

Developers are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Readers don't need GitHub: books and problems are sent from inside the app.

## License

[MIT](LICENSE)
