Justice Launcher 0.1.0 - Linux x64 (self-contained)
====================================================

Everything the launcher needs is inside this folder. You do not need Wine,
WebView2, GTK packages, WebKit packages or Java. Java 25 is included in
"runtime/" and the launcher uses it automatically.

START
-----
1. Extract this folder anywhere, for example:  ~/JusticeLauncher
     tar -xJf Justice-Launcher-0.1.0-linux-x64.tar.xz
2. Open a terminal in the folder and run:

       cd Justice-Launcher-linux-x64
       chmod +x JusticeLauncher.sh
       ./JusticeLauncher.sh

   (You can also double-click JusticeLauncher.sh and choose "Run".)

REQUIREMENTS
------------
- 64-bit Linux with an X11 desktop or XWayland (most desktops).
- glibc 2.39 or newer: Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch, etc.
- A working OpenGL driver (Mesa is fine).
- Internet access to install a Minecraft instance the first time.
- About 600 MB of free disk space after extraction.

ACCOUNTS
--------
Open the account menu in the top right corner of the launcher.
- Microsoft (premium): the launcher shows a short code. Open
  https://www.microsoft.com/link in your browser and type the code.
  The account must own Minecraft: Java Edition.
- Ely.by (free): sign in with your Ely.by email (or nickname) and
  password. Two-factor codes are supported. The launcher downloads
  authlib-injector on the first Ely.by launch so skins, capes and online
  Ely.by servers work.
- Guest (offline): type a name, no password.
Your password is never saved. Saved sessions are in accounts.json in the
launcher data folder.

NOTES
-----
- Do not move files out of this folder. The launcher finds its libraries,
  WebKit engine and Java by their paths inside the folder.
- Do not run the Windows files with Wine on Linux. WebView2 does not work
  in Wine. Use this package.
- This package is not code-signed. If your desktop asks, allow it to run.
- This package was built from the final v0.1.0 code on Ubuntu 24.04
  (GitHub Actions). It was not started on a real Linux desktop during the
  build. If the window does not open, run ./JusticeLauncher.sh in a
  terminal and send the text that is printed.
