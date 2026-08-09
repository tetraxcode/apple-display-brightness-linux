import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const WRITE_DELAY_MS = 16;
const RETRY_SECONDS = 5;
const MEDIA_KEYS_SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const SYSTEM_BRIGHTNESS_UP = 'screen-brightness-up-static';
const SYSTEM_BRIGHTNESS_DOWN = 'screen-brightness-down-static';

function runHelper(helper, args, cancellable, callback) {
    let process;
    try {
        process = Gio.Subprocess.new(
            [helper, ...args],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    } catch (error) {
        callback(null, `Could not start brightness helper: ${error.message}`);
        return;
    }
    process.communicate_utf8_async(null, cancellable, (source, result) => {
        try {
            const [, stdout, stderr] = source.communicate_utf8_finish(result);
            if (!source.get_successful()) {
                callback(null, stderr.trim() || 'Brightness helper failed');
                return;
            }
            callback(stdout.trim(), null);
        } catch (error) {
            if (!error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                callback(null, error.message);
        }
    });
}

const XdrBrightnessSlider = GObject.registerClass(
class XdrBrightnessSlider extends QuickSettings.QuickSlider {
    constructor(helper) {
        super({
            iconName: 'display-brightness-symbolic',
            iconLabel: 'Apple display brightness',
        });
        this.slider.accessible_name = 'Apple display brightness';
        this._helper = helper;
        this._osdIcon = new Gio.ThemedIcon({name: "display-brightness-symbolic"});
        this._cancellable = new Gio.Cancellable();
        this._writeSource = 0;
        this._retrySource = 0;
        this._updating = false;
        this._available = false;
        this._device = null;
        this._changedId = this.slider.connect('notify::value', () => this._queueWrite());
        this._refresh();
    }

    _refresh() {
        runHelper(this._helper, ["--detect"], this._cancellable, (device, detectError) => {
            if (detectError) {
                this._device = null;
                this._setAvailable(false);
                this._scheduleRetry();
                return;
            }
            this._device = device;
            runHelper(this._helper, ["--device", device, "--get"], this._cancellable,
                (output, error) => this._applyBrightness(output, error));
        });
    }

    _applyBrightness(output, error) {
        if (error) {
            this._device = null;
            this._setAvailable(false);
            this._scheduleRetry();
            return;
        }
        const percent = Number.parseInt(output, 10);
        if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
            console.warn("Apple Display Brightness: invalid helper output: " + output);
            this._setAvailable(false);
            this._scheduleRetry();
            return;
        }
        this._setAvailable(true);
        this._updating = true;
        this.slider.value = percent / 100;
        this._updating = false;
    }

    _setAvailable(available) {
        this._available = available;
        this.visible = available;
        this.reactive = available;
    }

    _scheduleRetry() {
        if (this._retrySource) return;
        this._retrySource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RETRY_SECONDS, () => {
            this._retrySource = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _queueWrite() {
        if (this._updating || !this._available || !this._device) return;
        if (this._writeSource) GLib.source_remove(this._writeSource);
        this._writeSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WRITE_DELAY_MS, () => {
            this._writeSource = 0;
            const percent = Math.round(this.slider.value * 100);
            runHelper(this._helper, ["--device", this._device, "--set", String(percent)],
                this._cancellable, (_output, writeError) => {
                    if (writeError) {
                        console.warn("Apple Display Brightness: " + writeError);
                        this._device = null;
                        this._setAvailable(false);
                        this._scheduleRetry();
                    }
                });
            return GLib.SOURCE_REMOVE;
        });
    }

    adjustBy(percent) {
        if (!this._available)
            return false;
        this.slider.value = Math.max(0, Math.min(1, this.slider.value + percent / 100));
        Main.osdWindowManager.show(
            -1, this._osdIcon, "Apple Display Brightness",
            this.slider.value);
        return true;
    }

    destroy() {
        this._cancellable.cancel();
        if (this._writeSource) GLib.source_remove(this._writeSource);
        if (this._retrySource) GLib.source_remove(this._retrySource);
        if (this._changedId) this.slider.disconnect(this._changedId);
        super.destroy();
    }
});

const XdrIndicator = GObject.registerClass(
class XdrIndicator extends QuickSettings.SystemIndicator {
    constructor(helper) {
        super();
        this.slider = new XdrBrightnessSlider(helper);
        this.quickSettingsItems.push(this.slider);
    }

    destroy() {
        this.quickSettingsItems.forEach(item => item.destroy());
        super.destroy();
    }
});

export default class XdrBrightnessExtension extends Extension {
    enable() {
        const helper = this.dir.get_child('bin').get_child('xdr-brightnessctl').get_path();
        this._indicator = new XdrIndicator(helper);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator, 2);
        this._settings = this.getSettings("org.gnome.shell.extensions.xdr-brightness");
        this._mediaKeysSettings = new Gio.Settings({schema_id: MEDIA_KEYS_SCHEMA});
        this._claimBrightnessKeys();
        this._addKeybinding("brightness-up", 1);
        this._addKeybinding("brightness-down", -1);
    }

    _claimBrightnessKeys() {
        if (!this._settings.get_boolean('system-shortcuts-overridden')) {
            this._settings.set_strv(
                'saved-system-brightness-up',
                this._mediaKeysSettings.get_strv(SYSTEM_BRIGHTNESS_UP));
            this._settings.set_strv(
                'saved-system-brightness-down',
                this._mediaKeysSettings.get_strv(SYSTEM_BRIGHTNESS_DOWN));
            this._settings.set_boolean('system-shortcuts-overridden', true);
        }

        // GNOME Settings Daemon otherwise races this extension for the same
        // accelerators. Clearing its bindings makes ownership deterministic.
        this._mediaKeysSettings.set_strv(SYSTEM_BRIGHTNESS_UP, []);
        this._mediaKeysSettings.set_strv(SYSTEM_BRIGHTNESS_DOWN, []);
    }

    _restoreBrightnessKeys() {
        if (!this._settings?.get_boolean('system-shortcuts-overridden'))
            return;

        this._mediaKeysSettings.set_strv(
            SYSTEM_BRIGHTNESS_UP,
            this._settings.get_strv('saved-system-brightness-up'));
        this._mediaKeysSettings.set_strv(
            SYSTEM_BRIGHTNESS_DOWN,
            this._settings.get_strv('saved-system-brightness-down'));
        this._settings.set_boolean('system-shortcuts-overridden', false);
    }

    _addKeybinding(name, direction) {
        Main.wm.addKeybinding(
            name,
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this._indicator.slider.adjustBy(
                direction * this._settings.get_uint("brightness-step")));
    }

    disable() {
        Main.wm.removeKeybinding("brightness-up");
        Main.wm.removeKeybinding("brightness-down");
        this._restoreBrightnessKeys();
        this._indicator?.destroy();
        this._indicator = null;
        this._mediaKeysSettings = null;
        this._settings = null;
    }
}
