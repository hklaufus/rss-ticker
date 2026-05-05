/* extension.js
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import Gio from "gi://Gio";
import GObject from "gi://GObject";
import Pango from "gi://Pango";
import Soup from "gi://Soup";
import St from "gi://St";

Gio._promisify(Soup.Session.prototype, "send_and_read_async", "send_and_read_finish");

import {
  Extension,
  gettext as _,
} from "resource:///org/gnome/shell/extensions/extension.js";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";

const RssTicker = GObject.registerClass(
  class RssTicker extends PanelMenu.Button {
    _init(settings) {
      super._init(0.0, _("RSS Ticker Bar"));

      this.settings = settings;
      this.ticker = null;
      this.tickerLabel = null;
      this.currentFeeds = [];
      this.fetchTimer = null;

      this._startupCompleteId = null;
      this._settingsChangedIds = [];
      this._hoveredItemIndex = -1;
      this._bannerText = '';
      this._tickerInChrome = false;

      this.initUI();
      this._connectSettings();

      if (Main.layoutManager._startingUp) {
        this._startupCompleteId = Main.layoutManager.connect(
          "startup-complete",
          () => {
            Main.layoutManager.disconnect(this._startupCompleteId);
            this._startupCompleteId = null;
            this.initTickerBar();
            this.loadRSSFeeds();
          },
        );
      } else {
        this.initTickerBar();
        this.loadRSSFeeds();
      }
    }

    _connectSettings() {
      const connect = (key, handler) => {
        this._settingsChangedIds.push(this.settings.connect(`changed::${key}`, handler));
      };

      connect('height', () => {
        if (this.ticker) {
          this.ticker.height = this.settings.get_int('height');
          this.updateTickerBarPosition();
        }
      });

      connect('transparency', () => {
        if (this.ticker)
          this.ticker.opacity = Math.round(this.settings.get_double('transparency') * 255);
      });

      connect('location', () => {
        if (this.ticker)
          this.updateTickerBarPosition();
      });

      connect('always-on-top', () => {
        if (this.ticker) {
          this._removeTickerFromScene();
          this._addTickerToScene();
          this.updateTickerBarPosition();
          if (this.tickerLabel && this._bannerText)
            this.startScrolling();
        }
      });

      connect('rss-urls', () => {
        this.loadRSSFeeds();
      });

      for (const key of ['font-family', 'font-size', 'font-color', 'font-style']) {
        connect(key, () => {
          if (this.tickerLabel)
            this._applyFontSettings();
        });
      }
    }

    _applyFontSettings() {
      const family = this.settings.get_string('font-family');
      const size = this.settings.get_int('font-size');
      const color = this.settings.get_string('font-color');
      const fontStyle = this.settings.get_string('font-style');

      const weight = fontStyle.includes('bold') ? 'bold' : 'normal';
      const style = fontStyle.includes('italic') ? 'italic' : 'normal';

      this.tickerLabel.style =
        `font-family: "${family}"; font-size: ${size}px; color: ${color}; font-weight: ${weight}; font-style: ${style};`;
    }

    initUI() {
      this.add_child(
        new St.Icon({
          icon_name: "application-rss+xml-symbolic",
          style_class: "system-status-icon",
        }),
      );
    }

    initTickerBar() {
      const monitor = Main.layoutManager.primaryMonitor;
      const height = this.settings.get_int("height");
      const opacity = Math.round(this.settings.get_double("transparency") * 255);

      this.ticker = new St.BoxLayout({
        style_class: "rss-ticker-bar",
        width: monitor.width,  // always span the full monitor width
        height,
        opacity,
        reactive: true,
      });

      this.ticker.connect("button-press-event", (_actor, event) => {
        this._onTickerClicked(event);
        return Clutter.EVENT_STOP;
      });

      this.ticker.connect("motion-event", (_actor, event) => {
        this._onTickerMotion(event);
        return Clutter.EVENT_PROPAGATE;
      });

      this.ticker.connect("leave-event", () => {
        if (this._hoveredItemIndex !== -1) {
          this._hoveredItemIndex = -1;
          this._renderBanner();
        }
        return Clutter.EVENT_PROPAGATE;
      });

      // Clip so the label doesn't overflow the bar
      const clip = new St.Bin({
        clip_to_allocation: true,
        x_expand: true,
        y_expand: true,
      });

      this.tickerLabel = new St.Label({
        text: _("Loading RSS feeds\u2026"),
        style_class: "rss-label",
        y_align: Clutter.ActorAlign.CENTER,
      });
      this.tickerLabel.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;

      this._applyFontSettings();
      clip.set_child(this.tickerLabel);
      this.ticker.add_child(clip);

      this._addTickerToScene();
      this.updateTickerBarPosition();
    }

    _addTickerToScene() {
      const alwaysVisible = this.settings.get_boolean('always-on-top');
      Main.layoutManager.addChrome(this.ticker, {
        affectsStruts: alwaysVisible,
        trackFullscreen: !alwaysVisible,
      });
      this._tickerInChrome = true;
    }

    _removeTickerFromScene() {
      if (this._tickerInChrome) {
        Main.layoutManager.removeChrome(this.ticker);
        this._tickerInChrome = false;
      }
    }

    updateTickerBarPosition() {
      const monitor = Main.layoutManager.primaryMonitor;
      const panelHeight = Main.panel.height;
      const [x, y] =
        this.settings.get_string("location") === "top"
          ? [monitor.x, monitor.y + panelHeight]
          : [monitor.x, monitor.y + monitor.height - this.settings.get_int("height")];
      this.ticker.set_position(x, y);
    }

    updateBanner() {
      const itemSep = "  \u2022  ";
      const groupSep = "   \u25c6   ";

      // Group consecutive items by sourceName
      const groups = [];
      for (const feed of this.currentFeeds) {
        const last = groups[groups.length - 1];
        if (last && last.items[0].sourceName === feed.sourceName)
          last.items.push(feed);
        else
          groups.push({ items: [feed] });
      }

      // Build text and ranges simultaneously.
      // Track both char positions (for _renderBanner's text.slice) and UTF-8
      // byte positions (for Pango's index_to_pos, used to compute pixel ranges).
      const enc = new TextEncoder();
      const byteLen = s => enc.encode(s).byteLength;

      this.itemRanges = [];
      const parts = [];
      let charPos = 0;
      let bytePos = 0;

      const append = s => {
        parts.push(s);
        charPos += s.length;
        bytePos += byteLen(s);
      };

      for (let g = 0; g < groups.length; g++) {
        const { items } = groups[g];
        if (g > 0)
          append(groupSep);

        append(`${items[0].sourceName}: `);

        for (let i = 0; i < items.length; i++) {
          if (i > 0)
            append(itemSep);

          const { title, url } = items[i];
          const cs = charPos, bs = bytePos;
          append(title);
          this.itemRanges.push({ url, start: cs, end: charPos, byteStart: bs, byteEnd: bytePos });
        }
      }

      this._bannerText = parts.join("") || _("No RSS feeds available");
      this._hoveredItemIndex = -1;
      this._renderBanner();

      // Defer layout-dependent work so the label has been laid out.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        this._computePixelRanges();
        this.startScrolling();
        return GLib.SOURCE_REMOVE;
      });
    }

    startScrolling() {
      this.tickerLabel.remove_all_transitions();

      const monitor = Main.layoutManager.primaryMonitor;
      const tickerWidth = monitor.width;
      const [, labelWidth] = this.tickerLabel.get_preferred_width(-1);

      // Start just off the right edge
      this.tickerLabel.translation_x = tickerWidth;

      const speed = 80; // pixels per second
      const duration = Math.round(((tickerWidth + labelWidth) / speed) * 1000);

      this.tickerLabel.ease({
        translation_x: -labelWidth,
        duration,
        mode: Clutter.AnimationMode.LINEAR,
        onComplete: () => {
          if (this.tickerLabel)
            this.startScrolling();
        },
      });
    }

    async fetchRSS(url) {
      const session = new Soup.Session();
      const message = Soup.Message.new("GET", url);
      message.request_headers.append(
        "User-Agent",
        "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
      );
      const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null);
      if (message.get_status() !== Soup.Status.OK)
        throw new Error(`HTTP ${message.get_status()}: ${url}`);

      // Honour the encoding declared in the XML header; fall back to UTF-8.
      const rawBytes = bytes.get_data();
      const sniffed = new TextDecoder("utf-8").decode(rawBytes.slice(0, 256));
      const encMatch = /encoding=["']([^"']+)["']/i.exec(sniffed);
      const encoding = encMatch ? encMatch[1].toLowerCase() : "utf-8";
      const data = new TextDecoder(encoding).decode(rawBytes);

      return this.parseXML(data, url, encoding);
    }

    parseXML(data, url = "", encoding = "utf-8") {
      const titleRegex = /<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i;

      // Support both RSS (<item>) and Atom (<entry>) feeds
      const isAtom = /<entry[\s>]/i.test(data);
      const itemTag = isAtom ? 'entry' : 'item';

      // Extract channel/feed title from content before the first item
      const channelData = data.split(new RegExp(`<${itemTag}[\\s>]`, 'i'))[0];
      const channelTitleMatch = titleRegex.exec(channelData);
      const channelTitle = channelTitleMatch ? channelTitleMatch[1].trim() : null;

      const getLinkFromItem = (xml) => {
        // RSS: <link>url</link>
        const rssLink = /<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i.exec(xml);
        if (rssLink) return rssLink[1].trim();
        // Atom: <link href="url" .../>
        const atomLink = /<link[^>]+href=["']([^"']+)["']/i.exec(xml);
        if (atomLink) return atomLink[1].trim();
        return null;
      };

      const items = [];
      const itemRegex = new RegExp(`<${itemTag}[\\s\\S]*?<\\/${itemTag}>`, 'g');
      let match;
      while ((match = itemRegex.exec(data)) !== null && items.length < 5) {
        const titleMatch = titleRegex.exec(match[0]);
        if (titleMatch)
          items.push({ title: titleMatch[1].trim(), url: getLinkFromItem(match[0]) });
      }

      console.log(`[RSS Ticker] ${url}: ${items.length} item(s) parsed (${isAtom ? 'Atom' : 'RSS'}, encoding: ${encoding})`);
      return { channelTitle, items };
    }

    async loadRSSFeeds() {
      const urls = this.settings
        .get_string("rss-urls")
        .split("\n")
        .map((u) => u.trim())
        .filter((u) => u.length > 0);

      try {
        const results = await Promise.all(
          urls.map((url) =>
            this.fetchRSS(url)
              .then(({ channelTitle, items }) =>
                items.map((item) => ({ ...item, sourceName: channelTitle ?? url })))
              .catch((err) => {
                console.error(`[RSS Ticker] Failed to fetch ${url}: ${err}`);
                return [];
              }),
          ),
        );
        this.currentFeeds = [].concat(...results);
        this.updateBanner();
      } catch (error) {
        console.error(`[RSS Ticker] Error loading feeds: ${error}`);
      }

      // Refresh every 10 minutes
      if (this.fetchTimer) {
        GLib.source_remove(this.fetchTimer);
      }
      this.fetchTimer = GLib.timeout_add_seconds(
        GLib.PRIORITY_DEFAULT,
        600,
        () => {
          this.loadRSSFeeds();
          return GLib.SOURCE_REMOVE;
        },
      );
    }

    _renderBanner() {
      if (!this.tickerLabel) return;
      const ct = this.tickerLabel.clutter_text;
      const text = this._bannerText;

      if (this._hoveredItemIndex < 0 || !this.itemRanges?.[this._hoveredItemIndex]) {
        ct.set_markup(GLib.markup_escape_text(text, -1));
        return;
      }

      const { start, end } = this.itemRanges[this._hoveredItemIndex];
      const before = GLib.markup_escape_text(text.slice(0, start), -1);
      const item   = GLib.markup_escape_text(text.slice(start, end), -1);
      const after  = GLib.markup_escape_text(text.slice(end), -1);
      ct.set_markup(`${before}<u><span foreground="#7ab3e0">${item}</span></u>${after}`);
    }

    _computePixelRanges() {
      if (!this.tickerLabel || !this.itemRanges?.length) return;
      const layout = this.tickerLabel.clutter_text.get_layout();
      if (!layout) return;
      for (const range of this.itemRanges) {
        const s = layout.index_to_pos(range.byteStart);
        const e = layout.index_to_pos(range.byteEnd);
        range.pixelStart = s.x / Pango.SCALE;
        range.pixelEnd = e.x / Pango.SCALE;
      }
    }

    _onTickerMotion(event) {
      if (!this.tickerLabel || !this.itemRanges?.length) return;

      const [stageX, stageY] = event.get_coords();
      const [ok, lx] = this.tickerLabel.transform_stage_point(stageX, stageY);
      if (!ok) return;

      const idx = this.itemRanges.findIndex(r =>
        r.pixelStart !== undefined && lx >= r.pixelStart && lx < r.pixelEnd
      );

      if (idx !== this._hoveredItemIndex) {
        this._hoveredItemIndex = idx;
        this._renderBanner();
      }
    }

    _onTickerClicked(_event) {
      if (this._hoveredItemIndex < 0) return;
      const item = this.itemRanges?.[this._hoveredItemIndex];
      if (item?.url)
        Gio.AppInfo.launch_default_for_uri(item.url, null);
    }

    cleanup() {
      for (const id of this._settingsChangedIds)
        this.settings.disconnect(id);
      this._settingsChangedIds = [];

      if (this._startupCompleteId) {
        Main.layoutManager.disconnect(this._startupCompleteId);
        this._startupCompleteId = null;
      }
      if (this.fetchTimer) {
        GLib.source_remove(this.fetchTimer);
        this.fetchTimer = null;
      }
      if (this.tickerLabel) {
        this.tickerLabel.remove_all_transitions();
        this.tickerLabel = null;
      }
      if (this.ticker) {
        this._removeTickerFromScene();
        this.ticker.destroy();
        this.ticker = null;
      }
    }
  },
);

export default class RssTickerExtension extends Extension {
  enable() {
    this._settings = this.getSettings();
    this._rss_ticker = new RssTicker(this._settings);

    this._rss_ticker.menu.addAction(_("Refresh feeds"), () =>
      this._rss_ticker.loadRSSFeeds(),
    );
    this._rss_ticker.menu.addAction(_("Preferences"), () =>
      this.openPreferences(),
    );

    Main.panel.addToStatusArea(this.uuid, this._rss_ticker);
  }

  disable() {
    this._rss_ticker.cleanup();
    this._rss_ticker.destroy();
    this._rss_ticker = null;
    this._settings = null;
  }
}
