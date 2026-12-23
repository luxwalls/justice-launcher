# Justice Launcher

A Minecraft launcher for Windows and Linux with the Justice Client theme and layout. Built with Tauri 2, React and TypeScript.

## Features

- Instance list and version list (Vanilla, Fabric, Forge, NeoForge)
- Install and launch Minecraft with a local Java runtime
- Offline player name, skin model and skin upload, with a 3D preview
- Settings for memory, Java path, game folder and accent color

## Website

Download hub, install guide and mod library: https://luxwalls.github.io/justice-launcher/

## Download

Files are in [Releases](../../releases/tag/v0.1.0):

### Windows 10/11, 64-bit

- `Justice-Launcher-Setup-0.1.0-x64.exe` - installer (recommended). It includes the WebView2 Runtime, so it installs without internet.
- `Justice-Launcher-0.1.0-windows-x64-portable.zip` - unzip and run `Justice Launcher.exe`. Keep `WebView2Loader.dll` in the same folder.

Do not run the Windows files with Wine on Linux: WebView2 does not work in Wine. Use the Linux package instead.

### Linux, 64-bit (self-contained)

- `Justice-Launcher-0.1.0-linux-x64.tar.xz` - extract with `tar -xJf Justice-Launcher-0.1.0-linux-x64.tar.xz`, then run `./JusticeLauncher.sh` inside the folder.

The Linux package includes everything it needs: the launcher, the WebKit engine, the GTK libraries and Java 25. It does not need Wine or extra packages. It needs an X11 desktop or XWayland, a working OpenGL driver, and glibc 2.39 or newer (Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch).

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

Project layout:

- `src/` - React UI (Play, Instances, Skins pages)
- `src-tauri/` - Rust backend (instances, version manifest, download, install, launch)
- `public/fonts/` - bundled UI fonts (no internet needed)
- `release/` - build output and README

## Status

- Vanilla 26.4.1 and Fabric 26.4.1 + loader 0.20.1: install and launch tested on Linux with Java 25.
- Linux bundle: the window opens and shows the UI in a headless X11 test.
- Windows exe and installer: rebuilt with the fix, but not run on Windows yet.
- Forge and NeoForge: install code is included but not tested.
- Accounts are offline profiles only.

This is an independent rebuild. It uses the official Mojang version manifest and the public Fabric, Forge and NeoForge endpoints.
