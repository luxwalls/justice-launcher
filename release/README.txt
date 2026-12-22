Justice Launcher 0.1.0 - Windows x64 and Linux x64
==================================================

Everything you need is inside each package. You do not need to install
any runtime, browser or Java.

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

MINECRAFT NOTES
---------------
- Java 25 is included on Linux. On Windows, Minecraft 26.4.1 needs Java 25
  on your PC. If "java" is not on PATH, open Settings in the launcher and
  set the full path to java.exe, for example:
  C:\Program Files\Eclipse Adoptium\jdk-25\bin\java.exe
- Internet access is needed to install a Minecraft instance the first time.
- Accounts are offline profiles only. There is no Microsoft login.

NOTES
-----
- The Windows files are not code-signed. Windows SmartScreen may show a
  warning. Click "More info", then "Run anyway".
- The launchers were not run on a Windows PC during the build. Please
  report any error you see, with the text from the error.
- SHA-256 checksums are in SHA256SUMS.txt.
