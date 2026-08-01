SHELL := /bin/bash
UUID := xdr-brightness@synthrails.dev
BUILD := build
EXTENSION := $(BUILD)/$(UUID)
PREFIX ?= /usr/local

.PHONY: all helper extension check install install-helper install-extension uninstall clean

all: helper extension

helper: $(BUILD)/xdr-brightnessctl

$(BUILD)/xdr-brightnessctl: src/xdr-brightnessctl.cpp
	@mkdir -p $(BUILD)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -std=c++17 -Wall -Wextra -Wpedantic -Werror -O2 $< -o $@

extension: helper
	@rm -rf $(EXTENSION)
	@mkdir -p $(EXTENSION)/bin
	@mkdir -p $(EXTENSION)/schemas
	cp extension/extension.js extension/metadata.json extension/stylesheet.css $(EXTENSION)/
	cp extension/schemas/*.xml $(EXTENSION)/schemas/
	glib-compile-schemas $(EXTENSION)/schemas
	cp $(BUILD)/xdr-brightnessctl $(EXTENSION)/bin/

check: all
	$(BUILD)/xdr-brightnessctl --self-test
	python3 tests/test_extension.py

install: install-helper install-extension

install-helper: helper
	install -Dm755 $(BUILD)/xdr-brightnessctl $(DESTDIR)$(PREFIX)/bin/xdr-brightnessctl
	install -Dm644 data/60-apple-xdr-brightness.rules $(DESTDIR)/etc/udev/rules.d/60-apple-xdr-brightness.rules

install-extension: extension
	rm -rf "$$HOME/.local/share/gnome-shell/extensions/$(UUID)"
	cp -r $(EXTENSION) "$$HOME/.local/share/gnome-shell/extensions/$(UUID)"

uninstall:
	rm -f $(DESTDIR)$(PREFIX)/bin/xdr-brightnessctl
	rm -f $(DESTDIR)/etc/udev/rules.d/60-apple-xdr-brightness.rules
	rm -rf "$$HOME/.local/share/gnome-shell/extensions/$(UUID)"

clean:
	rm -rf $(BUILD)
