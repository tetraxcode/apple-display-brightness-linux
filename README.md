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

```sh
sudo apt install build-essential gnome-shell-extension-manager
make check
sudo make install-helper
make install-extension
sudo udevadm control --reload-rules
sudo udevadm trigger --subsystem-match=usbmisc
```

Log out and back in once, then enable the extension:

```sh
gnome-extensions enable xdr-brightness@synthrails.dev
```

Open the system menu at the right side of the top bar. The Apple display
slider appears beside the built-in brightness and volume controls. It is
hidden when no supported display is available.

The keyboard brightness up/down keys control the Apple display in 5% steps
and show GNOME’s brightness on-screen display. The bindings are only active
while the extension is enabled.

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
