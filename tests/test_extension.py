import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).parents[1]


class ExtensionPackagingTests(unittest.TestCase):
    def test_metadata(self):
        metadata = json.loads((ROOT / "extension/metadata.json").read_text())
        self.assertEqual(metadata["uuid"], "xdr-brightness@synthrails.dev")
        self.assertIn("46", metadata["shell-version"])
        self.assertEqual(metadata["settings-schema"], "org.gnome.shell.extensions.xdr-brightness")

    def test_extension_uses_no_shell_command_interpolation(self):
        source = (ROOT / "extension/extension.js").read_text()
        self.assertIn("Gio.Subprocess.new", source)
        self.assertIn("get_child('xdr-brightnessctl')", source)
        self.assertNotIn("/bin/sh", source)
        self.assertNotIn("bash -c", source)
        self.assertNotIn("${HELPER}", source)
        self.assertIn("[\"--device\", this._device, \"--set\"", source)


    def test_keyboard_shortcuts_are_packaged(self):
        source = (ROOT / "extension/extension.js").read_text()
        schema = (ROOT / "extension/schemas/org.gnome.shell.extensions.xdr-brightness.gschema.xml").read_text()
        self.assertIn("addKeybinding", source)
        self.assertIn("removeKeybinding", source)
        self.assertIn("new Gio.ThemedIcon", source)
        self.assertIn("_claimBrightnessKeys", source)
        self.assertIn("_restoreBrightnessKeys", source)
        self.assertIn("XF86MonBrightnessUp", schema)
        self.assertIn("XF86MonBrightnessDown", schema)
        self.assertIn("system-shortcuts-overridden", schema)


if __name__ == "__main__":
    unittest.main()
