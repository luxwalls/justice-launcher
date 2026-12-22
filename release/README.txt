Justice Launcher 0.1.0 - Windows x64
====================================

FILES
-----
Justice-Launcher-Setup-0.1.0-x64.exe
  Installer. Run it to install Justice Launcher for your Windows user.
  You do not need administrator rights.

Justice-Launcher-0.1.0-windows-x64-portable.zip
  Portable copy. Extract all files into one folder, then run
  "Justice Launcher.exe". Keep WebView2Loader.dll in the same folder.

REQUIREMENTS
------------
- Windows 10 or 11, 64-bit.
- Microsoft Edge WebView2 Runtime. Windows 10 and 11 usually include it.
  The installer downloads it if it is missing, so the installer needs
  internet access for that step.
- Java 25 for Minecraft 26.4.1. Older Minecraft versions can use Java 17
  or newer. If "java" is not on PATH, open Settings in the launcher and
  set the full path to java.exe, for example:
  C:\Program Files\Eclipse Adoptium\jdk-25\bin\java.exe
- Internet access to install a Minecraft instance the first time.

NOTES
-----
- Accounts are offline profiles only. There is no Microsoft login.
- The launcher files are not code-signed. Windows SmartScreen may show a
  warning. Click "More info", then "Run anyway".
- These files were built on Linux and were not run on a Windows PC during
  the build. Please report any error you see, with the text from the error.
