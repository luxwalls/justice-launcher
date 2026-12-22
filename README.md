# Justice Launcher

A Minecraft launcher for Windows with the Justice Client theme and layout. Built with Tauri 2, React and TypeScript.

## Features

- Instance list and version list (Vanilla, Fabric, Forge, NeoForge)
- Install and launch Minecraft with a local Java runtime
- Offline player name, skin model and skin upload, with a 3D preview
- Settings for memory, Java path, game folder and accent color

## Download (Windows 10/11, 64-bit)

Files are in [Releases](../../releases/tag/v0.1.0):

- `Justice-Launcher-Setup-0.1.0-x64.exe` - installer (recommended). It installs WebView2 if missing.
- `Justice-Launcher-0.1.0-windows-x64-portable.zip` - unzip and run `Justice Launcher.exe`. Keep `WebView2Loader.dll` in the same folder.

Notes:

- The files are not code-signed. On SmartScreen, click **More info -> Run anyway**.
- Minecraft 26.4.1 needs Java 25 on your PC.
- Vanilla and Fabric install and launch were tested on Linux. The Windows `.exe` was not run on Windows yet.
- SHA-256 checksums are in `SHA256SUMS.txt`.

## Build from source

Requirements: Node.js 20+, Rust (stable), and the Tauri 2 prerequisites for your OS.

```bash
npm install
npm run build        # typecheck + frontend build
npm run tauri build  # desktop app + installer
```

Project layout:

- `src/` - React UI (Play, Instances, Skins pages)
- `src-tauri/` - Rust backend (instances, version manifest, download, install, launch)
- `release/` - Windows build output and README

## Status

- Vanilla 26.4.1 and Fabric 26.4.1 + loader 0.20.1: install and launch tested on Linux with Java 25.
- Forge and NeoForge: install code is included but not tested.
- Accounts are offline profiles only.

This is an independent rebuild. It uses the official Mojang version manifest and the public Fabric, Forge and NeoForge endpoints.
