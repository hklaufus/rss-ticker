import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";
import Pango from "gi://Pango";
import PangoCairo from "gi://PangoCairo";

import {
  ExtensionPreferences,
  gettext as _,
} from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

export default class RssTickerPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings();

    const page = new Adw.PreferencesPage({
      title: _("General"),
      icon_name: "dialog-information-symbolic",
    });
    window.add(page);

    // Appearance group
    const appearanceGroup = new Adw.PreferencesGroup({ title: _("Appearance") });
    page.add(appearanceGroup);

    // Location
    const locationRow = new Adw.ComboRow({
      title: _("Location"),
      model: new Gtk.StringList({ strings: [_("Top"), _("Bottom")] }),
    });
    locationRow.set_selected(settings.get_string("location") === "top" ? 0 : 1);
    locationRow.connect("notify::selected", () => {
      settings.set_string("location", locationRow.selected === 0 ? "top" : "bottom");
    });
    appearanceGroup.add(locationRow);

    // Width
    const widthRow = new Adw.SpinRow({
      title: _("Width"),
      adjustment: new Gtk.Adjustment({
        lower: 100,
        upper: 9999,
        step_increment: 10,
      }),
    });
    widthRow.set_value(settings.get_int("width"));
    widthRow.connect("notify::value", () => {
      settings.set_int("width", widthRow.get_value());
    });
    appearanceGroup.add(widthRow);

    // Height
    const heightRow = new Adw.SpinRow({
      title: _("Height"),
      adjustment: new Gtk.Adjustment({
        lower: 10,
        upper: 500,
        step_increment: 5,
      }),
    });
    heightRow.set_value(settings.get_int("height"));
    heightRow.connect("notify::value", () => {
      settings.set_int("height", heightRow.get_value());
    });
    appearanceGroup.add(heightRow);

    // Transparency
    const transparencyRow = new Adw.SpinRow({
      title: _("Transparency"),
      subtitle: _("0 = fully transparent, 1 = fully opaque"),
      digits: 2,
      adjustment: new Gtk.Adjustment({
        lower: 0,
        upper: 1,
        step_increment: 0.05,
      }),
    });
    transparencyRow.set_value(settings.get_double("transparency"));
    transparencyRow.connect("notify::value", () => {
      settings.set_double("transparency", transparencyRow.get_value());
    });
    appearanceGroup.add(transparencyRow);

    // Always visible
    const alwaysOnTopRow = new Adw.SwitchRow({
      title: _("Always Visible"),
      subtitle: _("Reserve screen space so maximised windows do not overlap the ticker"),
    });
    alwaysOnTopRow.set_active(settings.get_boolean("always-on-top"));
    alwaysOnTopRow.connect("notify::active", () => {
      settings.set_boolean("always-on-top", alwaysOnTopRow.get_active());
    });
    appearanceGroup.add(alwaysOnTopRow);

    // Font group
    const fontGroup = new Adw.PreferencesGroup({ title: _("Font") });
    page.add(fontGroup);

    // Font family
    const fontFamilies = PangoCairo.FontMap.get_default()
      .list_families()
      .map(f => f.get_name())
      .sort((a, b) => a.localeCompare(b));

    const currentFamily = settings.get_string("font-family");
    const familyIndex = fontFamilies.indexOf(currentFamily);

    const fontFamilyRow = new Adw.ComboRow({
      title: _("Font Family"),
      model: new Gtk.StringList({ strings: fontFamilies }),
    });
    fontFamilyRow.set_selected(familyIndex >= 0 ? familyIndex : 0);
    fontFamilyRow.connect("notify::selected", () => {
      settings.set_string("font-family", fontFamilies[fontFamilyRow.get_selected()]);
    });
    fontGroup.add(fontFamilyRow);

    // Font size
    const fontSizeRow = new Adw.SpinRow({
      title: _("Font Size"),
      subtitle: _("Size in pixels"),
      adjustment: new Gtk.Adjustment({
        lower: 6,
        upper: 96,
        step_increment: 1,
      }),
    });
    fontSizeRow.set_value(settings.get_int("font-size"));
    fontSizeRow.connect("notify::value", () => {
      settings.set_int("font-size", fontSizeRow.get_value());
    });
    fontGroup.add(fontSizeRow);

    // Font color
    const colorButton = new Gtk.ColorButton({ valign: Gtk.Align.CENTER });
    const rgba = new Gdk.RGBA();
    rgba.parse(settings.get_string("font-color"));
    colorButton.set_rgba(rgba);
    colorButton.connect("color-set", () => {
      const c = colorButton.get_rgba();
      const r = Math.round(c.red * 255).toString(16).padStart(2, "0");
      const g = Math.round(c.green * 255).toString(16).padStart(2, "0");
      const b = Math.round(c.blue * 255).toString(16).padStart(2, "0");
      settings.set_string("font-color", `#${r}${g}${b}`);
    });
    const fontColorRow = new Adw.ActionRow({ title: _("Font Color") });
    fontColorRow.add_suffix(colorButton);
    fontColorRow.set_activatable_widget(colorButton);
    fontGroup.add(fontColorRow);

    // Font style
    const fontStyleValues = ["normal", "bold", "italic", "bold italic"];
    const fontStyleRow = new Adw.ComboRow({
      title: _("Font Style"),
      model: new Gtk.StringList({
        strings: [_("Normal"), _("Bold"), _("Italic"), _("Bold Italic")],
      }),
    });
    fontStyleRow.set_selected(
      Math.max(0, fontStyleValues.indexOf(settings.get_string("font-style"))),
    );
    fontStyleRow.connect("notify::selected", () => {
      settings.set_string("font-style", fontStyleValues[fontStyleRow.selected]);
    });
    fontGroup.add(fontStyleRow);

    // RSS feeds group
    const feedsGroup = new Adw.PreferencesGroup({ title: _("RSS Feeds") });
    page.add(feedsGroup);

    // RSS URLs
    const rssTextView = new Gtk.TextView({
      vexpand: true,
      wrap_mode: Gtk.WrapMode.WORD_CHAR,
      top_margin: 8,
      bottom_margin: 8,
      left_margin: 8,
      right_margin: 8,
    });
    rssTextView.get_buffer().set_text(settings.get_string("rss-urls"), -1);
    rssTextView.get_buffer().connect("changed", () => {
      const buf = rssTextView.get_buffer();
      settings.set_string(
        "rss-urls",
        buf.get_text(buf.get_start_iter(), buf.get_end_iter(), false),
      );
    });

    const scrolled = new Gtk.ScrolledWindow({
      min_content_height: 120,
      child: rssTextView,
    });

    const rssRow = new Adw.PreferencesRow({ title: _("RSS URLs (one per line)") });
    const rssBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    rssBox.append(new Gtk.Label({
      label: _("RSS URLs (one per line)"),
      xalign: 0,
      margin_top: 8,
      margin_start: 8,
    }));
    rssBox.append(scrolled);
    rssRow.set_child(rssBox);
    feedsGroup.add(rssRow);
  }
}
