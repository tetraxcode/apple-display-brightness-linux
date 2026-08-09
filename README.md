# Apple Display Brightness for Linux

A native GNOME Quick Settings slider for the Apple Pro Display XDR and Apple
Studio Display on Linux. Brightness is changed in hardware through the
display's USB HID monitor-control interface; this is not a software dimming
overlay.

The project has two deliberately small parts:

- `xdr-brightnessctl`, an auto-detecting, dependency-free native helper bundled with the extension.
- A GNOME Shell 45–50 extension which provides the slider, debounces writes,
  and automatically handles display disconnects and reconnects.

## Supported hardware

| Display | USB ID |
| --- | --- |
| Apple Pro Display XDR (2019) | `05ac:9243` |
| Apple Studio Display (2022) | `05ac:1114` |

The USB leg of the display cable must be connected. A video-only connection
cannot carry brightness commands.

### Tested cable

This setup has been tested with this
[DisplayPort + USB-A to USB-C cable](https://a.co/d/04fb5oGF). The DisplayPort
connector carries video while the USB-A connector is required for brightness
control.

## Install on Ubuntu 24.04+

Open a terminal and install the required tools:

```sh
sudo apt update
sudo apt install git build-essential gnome-shell-extension-manager
```

Clone the project and enter its directory:

```sh
git clone https://github.com/tetraxcode/apple-display-brightness-linux.git
cd apple-display-brightness-linux
```

Build, test, and install the hardware helper and GNOME extension:

```sh
make check
sudo make install-helper
make install-extension
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=usbmisc
```

Log out of Ubuntu and log back in. Then enable the extension:

```sh
gnome-extensions enable xdr-brightness@synthrails.dev
```

## Use

Open the system menu at the right side of the top bar. The Apple display
brightness slider appears with the built-in sound and brightness controls. It
is hidden when no supported display is connected.

The keyboard brightness up/down keys adjust the Apple display in 5% steps and
show GNOME’s brightness on-screen display. While enabled, the extension takes
ownership of GNOME's display-brightness shortcuts and restores the original
bindings when disabled.

### Keyboard shortcuts

No manual shortcut setup is required. The extension automatically uses the
keyboard's `XF86MonBrightnessUp` and `XF86MonBrightnessDown` keys.

Do not create GNOME custom shortcuts for these keys. In particular, remove any
legacy shortcuts that run `asdcontrol`, `xdr-brightnessctl`, or another display
brightness command. Multiple handlers for the same media keys can overwrite
one another during login and make only one direction work intermittently.

Legacy shortcuts can be removed under **Settings → Keyboard → View and
Customize Shortcuts → Custom Shortcuts**. After installing, updating, or
removing conflicting shortcuts, log out and back in before testing the keys.

## Update

From the cloned repository directory:

```sh
git pull --ff-only
make check
sudo make install-helper
make install-extension
```

Log out and back in to load the updated extension.

## Uninstall

```sh
gnome-extensions disable xdr-brightness@synthrails.dev
rm -rf ~/.local/share/gnome-shell/extensions/xdr-brightness@synthrails.dev
sudo rm -f /usr/local/bin/xdr-brightnessctl
sudo rm -f /etc/udev/rules.d/60-apple-xdr-brightness.rules
sudo udevadm control --reload-rules
```

Log out and back in to finish removing the extension.

## Diagnose

```sh
xdr-brightnessctl --detect
xdr-brightnessctl --get
xdr-brightnessctl --set 50
journalctl --user -f -o cat /usr/bin/gnome-shell
```

If detection says no accessible display, verify `lsusb` contains one of the
USB IDs above and reconnect the display after installing the udev rule.

## Development

`make check` compiles with strict warnings, runs the native conversion
self-test, validates extension metadata, and checks that commands are executed
without a shell. Use `make clean` to remove generated files.

## Security

The udev rule uses `TAG+="uaccess"`, allowing only the active local session to
open the matching display HID node. The GNOME extension invokes the helper with
an argument array and never interpolates shell commands.

## Attribution and license

The USB HID control technique is derived from
[ASDControl](https://github.com/nikosdion/asdcontrol) by Nicholas K.
Dionysopoulos, based on ACDControl by Pavel Gurevich. The project is licensed
under GPL-2.0-or-later. See [LICENSE](LICENSE).
