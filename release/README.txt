Justice Launcher 0.1.0 - Windows x64 and Linux x64
==================================================

Everything you need is inside each package. You do not need to install
any runtime, browser or Java.

WHAT IS IN THIS BUILD (v0.1.0 final)
------------------------------------
- Accounts, from the account menu (top right):
  * Microsoft (premium). The launcher shows a short code. Open
    https://www.microsoft.com/link in your browser and type the code.
    The account must own Minecraft: Java Edition. The session renews
    itself with a saved refresh token.
  * Ely.by (free). Sign in with your Ely.by email (or nickname) and
    password. Two-factor codes are supported. The launcher downloads
    authlib-injector on the first Ely.by launch so skins, capes and
    online Ely.by servers work.
  * Guest (offline). Type a name, no password.
  Your password is never saved. Saved sessions are in accounts.json in
  the launcher data folder.
- Fast, resumable installs: parallel connections, multi-part big files,
  retries, SHA-1 checks and a Cancel button. Download threads are set in
  Settings.
- Play dashboard: worlds, instance stats, playtime, disk use and tips.
- Mods page: Modrinth mods, resource packs and shaders, filtered to the
  instance version and loader, with required dependencies.
- Wardrobe: 20 capes with matching skins, front and back preview.
- Theme editor: 8 presets plus custom primary, secondary and background
  colors.

WINDOWS (10/11, 64-bit)
-----------------------
Justice-Launcher-Setup-0.1.0-x64.exe
  Installer. Run it to install Justice Launcher for your Windows user.
  You do not need administrator rights. The installer includes the
  Microsoft Edge WebView2 Runtime, so it does not download anything.

Justice-Launcher-0.1.0-windows-x64-portable.zip
  Portable copy. Extract all files into one folder, then run
  "Justice Launcher.exe". Keep WebView2Loader.dll in the same folder.
  Windows 10 and 11 usually include WebView2 already. If not, the app
  needs the WebView2 Runtime installed (use the installer for that).

  Do not run these Windows files with Wine on Linux. WebView2 does not
  work in Wine. Use the Linux package instead.

LINUX (64-bit, self-contained)
------------------------------
Justice-Launcher-0.1.0-linux-x64.tar.xz
  Extract it, then run:

      tar -xJf Justice-Launcher-0.1.0-linux-x64.tar.xz
      cd Justice-Launcher-linux-x64
      chmod +x JusticeLauncher.sh
      ./JusticeLauncher.sh

  It includes the launcher, the WebKit engine, the GTK libraries and
  Java 25. It does not need Wine and does not need extra packages.
  Needs an X11 desktop or XWayland, a working OpenGL driver, and
  glibc 2.39 or newer (Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch).
  This Linux file is built from the same final code as the Windows
  files. It has the account sign-in screen (Microsoft, Ely.by and
  guest), the Mods page, capes and the faster downloader.

MINECRAFT NOTES
---------------
- Java 25 is included on Linux. On Windows, Minecraft 26.4.1 needs Java 25
  on your PC. If "java" is not on PATH, open Settings in the launcher and
  set the full path to java.exe, for example:
  C:\Program Files\Eclipse Adoptium\jdk-25\bin\java.exe
- Internet access is needed to install a Minecraft instance the first time.
- Microsoft sign-in needs a Microsoft account that owns Minecraft: Java
  Edition. If the account has no Xbox profile, sign in once at xbox.com.
- Ely.by sign-in needs an Ely.by account (free at account.ely.by).

NOTES
-----
- The Windows files are not code-signed. Windows SmartScreen may show a
  warning. Click "More info", then "Run anyway".
- The Windows files were not run on a Windows PC during the build.
- The Linux package was built on Ubuntu 24.04 by GitHub Actions. It was
  not started on a real Linux desktop during the build.
- Please report any error you see, with the text from the error.
- SHA-256 checksums are in SHA256SUMS.txt.
