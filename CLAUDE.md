# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

RSS Ticker Bar is a GNOME Shell extension (UUID: `rss-ticker@hans.klaufus`) that displays a scrolling ticker bar with RSS feed headlines at the top or bottom of the screen. It targets GNOME Shell 49, 50 and 51.

## Development Commands

Run GNOME Shell in development/test mode (Wayland):
```bash
dbus-run-session gnome-shell --wayland
```

Recompile the GSettings schema after modifying `schemas/org.gnome.shell.extensions.rssticker.gschema.xml`:
```bash
glib-compile-schemas schemas/
```

Install for local testing (symlink or copy to):
```
~/.local/share/gnome-shell/extensions/rss-ticker@hans.klaufus/
```

## Architecture

There is no build system — this is pure JavaScript (GJS) loaded directly by GNOME Shell.

### Key Files

- **extension.js** — Main extension code. `RssTicker` extends `PanelMenu.Button` and handles all ticker logic: panel placement, RSS fetching via `Soup`, XML parsing, and text display. `RssTickerExtension` is the entry point (`enable()`/`disable()`).
- **prefs.js** — Preferences UI built with GTK. `RssTickerPreferences` wires GSettings keys to controls (location, width, height, transparency, always-on-top, RSS URLs).
- **schemas/org.gnome.shell.extensions.rssticker.gschema.xml** — Defines all 6 GSettings keys. Must be recompiled after changes.
- **stylesheet.css** — Minimal CSS for the ticker bar and label styling.

### Extension Lifecycle

GNOME Shell calls `enable()` and `disable()` on the exported `RssTickerExtension` instance. `enable()` instantiates `RssTicker` and inserts it into the panel; `disable()` destroys it.

### RSS Feed Flow

`fetchRSS(url)` uses `Soup.Session` for async HTTP requests → `parseXML(response)` extracts the first 5 `<title>` and `<link>` elements (RSS and Atom) → `updateBanner()` groups items by source, joins titles with `•` separators and `◆` between sources, and starts a `Clutter.ease()` scroll animation on the `St.Label`. `loadRSSFeeds()` fetches all configured URLs concurrently and schedules a refresh every 10 minutes via `GLib.timeout_add_seconds`.

Hover and click hit-testing use pixel ranges computed by `_computePixelRanges()` via Pango's `index_to_pos()` (takes UTF-8 byte offsets). This avoids relying on `ClutterText.coords_to_position()` whose return type (byte vs character index) varies across mutter versions. `_onTickerMotion` compares the cursor's label-local x (from `transform_stage_point`) against these pixel ranges; `_onTickerClicked` opens the URL of the currently highlighted item.

### Settings

All user settings are read/written via GSettings with schema `org.gnome.shell.extensions.rssticker`. Settings include: `location` (top/bottom), `width`, `height`, `transparency`, `always-on-top`, `rss-urls` (newline-separated URLs).
