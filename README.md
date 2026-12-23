# Justice Launcher

A Minecraft launcher for Windows and Linux with the Justice Client theme and layout. Built with Tauri 2, React and TypeScript.

## Features

- Instance list and version list (Vanilla, Fabric, Forge, NeoForge)
- Install and launch Minecraft with a local Java runtime
- Accounts: Microsoft (premium, device-code sign-in with refresh), Ely.by (free, email and password, with 2FA support) and guest (name only). Sign-in window matches the launcher theme
- Fast, resumable downloads: parallel connections, multi-part files, retries with backoff, SHA-1 checks, cancel button (downloaded parts are kept for next time)
- Play dashboard: worlds, instance stats, playtime, disk use, quick actions and tips
- Mods and packs page: browse Modrinth (mods, resource packs, shaders) filtered to the selected instance version and loader, install with required dependencies, then enable, disable or remove files
- Skins and wardrobe: player name, skin upload, 20 built-in capes with matching skins, front and back preview
- Full theme editor: 8 presets plus custom primary color, secondary color and background
- Offline player name (used when no account is signed in), skin model and skin upload
- Settings for memory, Java path, game folder and download threads

## Website

Download hub, install guide and mod library: https://luxwalls.github.io/justice-launcher/

## Download

Files are in [Releases](../../releases/tag/v0.1.0):

### Windows 10/11, 64-bit

- `Justice-Launcher-Setup-0.1.0-x64.exe` - installer (recommended). It includes the WebView2 Runtime, so it installs without internet.
- `Justice-Launcher-0.1.0-windows-x64-portable.zip` - unzip and run `Justice Launcher.exe`. Keep `WebView2Loader.dll` in the same folder.

Do not run the Windows files with Wine on Linux: WebView2 does not work in Wine. Use the Linux package instead.

### Linux, 64-bit (self-contained)

- `Justice-Launcher-0.1.0-linux-x64.tar.xz` - extract it and run `./Justice-Launcher-linux-x64/JusticeLauncher.sh`. It includes WebKit, GTK and Java 25. It needs an X11 desktop or XWayland, a working OpenGL driver, and glibc 2.39 or newer (Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch).

### Notes

- Java 25 is included in the Linux package. On Windows, Minecraft 26.4.1 needs Java 25 on your PC.
- The Windows files are not code-signed. On SmartScreen, click **More info -> Run anyway**.
- SHA-256 checksums are in `SHA256SUMS.txt`.

## Build from source

Requirements: Node.js 20+, Rust (stable), and the Tauri 2 prerequisites for your OS.

```bash
npm install
npm run build        # typecheck + frontend build
npm run tauri build  # desktop app + installer
```

The frontend is bundled into the app only when the Tauri `custom-protocol` feature is on. `npm run tauri build` enables it. A plain `cargo build --release` makes a dev binary that loads `http://localhost:3001` and shows a white window.

## Project layout

Everything is split into small files so one feature can change without touching the rest.

- `src/` - React UI
  - `pages/PlayPage.tsx` - hero, dashboard, library
  - `pages/InstancesPage.tsx` - instance list
  - `pages/ModsPage.tsx` - Modrinth browser, dependency install, installed files
  - `pages/SkinsPage.tsx` - profile, skin upload, wardrobe
  - `components/` - top nav, settings drawer, dashboard, modal, effects
  - `components/AccountModal.tsx` - Microsoft, Ely.by and guest sign-in
  - `lib/types.ts` - data types, color lists, theme presets, defaults
  - `lib/theme.ts` - applies primary, secondary and background colors
  - `lib/modrinth.ts` - Modrinth search, version filter, install plan
  - `lib/tips.ts` - dashboard tips
  - `lib/wardrobe.ts` - generated list of capes (see below)
- `src-tauri/src/` - Rust backend
  - `download.rs` - resumable parallel downloader (retries, ranges, SHA-1, cancel)
  - `install.rs` - install pipeline (version JSON, client, libraries, assets, loader)
  - `minecraft.rs` - metadata helpers + launch command (uses the active account, adds authlib-injector for Ely.by)
  - `auth.rs` - accounts: Microsoft device code + Xbox chain, Ely.by login/refresh, guest, token store
  - `content.rs` - install / list / toggle / delete instance content
  - `wardrobe.rs` - saves the wardrobe files and syncs them into instances
  - `lib.rs` - app state and Tauri commands
- `scripts/gen_wardrobe.py` - generates the 20 capes, 20 matching skins and `src/lib/wardrobe.ts`
- `scripts/bundle-linux.sh` - builds the self-contained Linux package (libraries, WebKit helpers, Java 25, `tar.xz`); used by the Linux CI job
- `wardrobe-mod/` - optional Fabric client mod (Justice Wardrobe) that shows the chosen cape and skin in game
- `src-tauri/resources/wardrobe/` - mod jars bundled into the app (added by the build workflow)
- `public/fonts/` - bundled UI fonts (no internet needed)
- `docs/` - website (GitHub Pages)
- `release/` - build output and README

## How to change things later

- **Colors and theme**: edit `PRIMARY_COLORS`, `ACCENTS`, `THEMES` or `DEFAULT_SETTINGS` in `src/lib/types.ts`. CSS reads the variables set in `src/lib/theme.ts`.
- **Capes and skins**: edit `DESIGNS` in `scripts/gen_wardrobe.py`, then run `python3 scripts/gen_wardrobe.py` (needs Pillow). It rewrites the PNGs and `src/lib/wardrobe.ts`.
- **Tips**: edit `src/lib/tips.ts`.
- **Mods page filters**: edit `buildFacets` in `src/lib/modrinth.ts`.
- **Download behavior**: threads live in Settings (`download_threads`); the retry count and multi-part size are constants at the top of `src-tauri/src/download.rs`.
- **Dashboard**: `src/components/InstanceDash.tsx`.
- **Sign-in services**: endpoints and the Microsoft client id are constants at the top of `src-tauri/src/auth.rs`. Accounts are saved in `<data dir>/accounts.json` (mode 0600 on Linux/macOS). Passwords are never saved.
- **Authlib-injector** (needed for Ely.by): version and URL are constants in `src-tauri/src/auth.rs`; the jar is downloaded once to `<data dir>/meta/`.

## Status

- Vanilla and Fabric install and launch were tested on Linux with Java 25 in an earlier build.
- The new downloader was tested on its own against real Mojang files: multi-part client download, cancel and resume, skip of valid files, 150 assets in parallel, clean failure on a missing file.
- Forge and NeoForge: install code is included but not tested.
- Accounts: Microsoft device-code start, token polling error path, Ely.by login error path, Ely.by token validate, authlib-injector download and the Ely.by authlib metadata were checked against the live services from this machine. A full Microsoft sign-in with a real Minecraft account and a full Ely.by sign-in with a real password were not done here. The sign-in window, account switching, sign-out and the locked player name were checked in the browser preview (demo mode).
- Windows installer, portable zip and Linux package are rebuilt by the workflow from the latest code. The Linux job runs on Ubuntu 24.04 and builds the package with `scripts/bundle-linux.sh` (WebKit and GTK libraries, WebKit helper processes, Java 25). The Linux package from the workflow was not started on a real Linux desktop here.
- Justice Wardrobe mod: source is included and the build workflow compiles it best effort, but it has not been run in game yet. Without the mod jar, capes show in the launcher only.

This is an independent rebuild. It uses the official Mojang version manifest, Modrinth and the public Fabric, Forge and NeoForge endpoints.
