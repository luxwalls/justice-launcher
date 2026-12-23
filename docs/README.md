# Justice Launcher Website

Official download hub and curated mod library for **Justice Launcher** — built in the **Justice Client** design system: dark violet glass, Space Grotesk, and an aurora night-sky backdrop (`#070510` / `#120c20` / `#8b5cf6` / `#f1edfb`).

**Live site:** https://luxwalls.github.io/justice-launcher-website/

## Features

- Animated pixel-moon emblem (from the launcher logo) and splash intro
- Aurora backdrop with drifting mist and twinkling glitter dust (canvas), plus quiet synthesized click sounds (Web Audio API, no audio files)
- Glass navbar and hero with live Modrinth search, ambience toggle, and loader filters (`Fabric` / `Forge` / `NeoForge` / `Quilt`)
- **Justice Launcher Download Hub (`#launcher-ad`)** with the real v0.1.0 release files: Windows installer, Windows portable zip, and the self-contained Linux package
- Install guide (`install.html`) for Windows and Linux, with copy buttons for the Linux start command and SHA-256 check
- Showcase reel (`ad.html`) with a replay button
- Curated 5-category mod grid merged live with Modrinth's API and one-click `.jar` downloads

Built as static zero-build HTML/CSS/JS, ready for GitHub Pages. Download links in `index.html`, `ad.html` and `install.html` point to the `luxwalls/justice-launcher` v0.1.0 release assets.

## Files

- `index.html` — main hub: splash, hero, download popup, curated library, catalog, loaders, steps
- `install.html` — download and install steps for Windows and Linux
- `ad.html` — animated showcase page
- `assets/justice.css` — Justice theme layer (fonts, violet glass, aurora, buttons)
- `assets/justice.js` — aurora/particle backdrop and click sounds
- `assets/fonts/` — Space Grotesk and JetBrains Mono (self-hosted, no Google Fonts)
- `assets/logo.png`, `assets/justice-aurora.jpg` — logo and hero art
- `mods.json`, `fun.json`, `tech.json`, `adventure.json`, `utility.json` — curated mod picks

## Tech

- `Space Grotesk` + `JetBrains Mono` (bundled woff2)
- Vanilla JavaScript (WebAudio sounds, canvas particles, Modrinth API sync, IntersectionObserver reveals)
- No build step needed: open `index.html` or serve the folder with any static server

## Local check

```bash
python3 -m http.server 3001
```

## License

All rights reserved © Justice Launcher.
