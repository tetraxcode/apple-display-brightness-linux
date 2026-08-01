/*
 * Copyright (C) 2026 xdr-brightness contributors
 *
 * USB HID monitor-control technique derived from ASDControl by Nicholas K.
 * Dionysopoulos, itself based on ACDControl by Pavel Gurevich. GPL-2.0-or-later.
 */
#include <algorithm>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <filesystem>
#include <iostream>
#include <linux/hiddev.h>
#include <optional>
#include <stdexcept>
#include <string>
#include <sys/ioctl.h>
#include <unistd.h>
#include <vector>

namespace fs = std::filesystem;

namespace {
constexpr unsigned kAppleVendor = 0x05ac;
constexpr unsigned kProDisplayXdr = 0x9243;
constexpr unsigned kStudioDisplay = 0x1114;
constexpr int kMinBrightness = 400;
constexpr int kMaxBrightness = 60000;
constexpr int kBrightnessReport = 1;
constexpr unsigned kBrightnessUsage = 0x820001;

class Error : public std::runtime_error {
public:
    using std::runtime_error::runtime_error;
};

class Fd {
public:
    explicit Fd(const fs::path& path, int flags) : value_(::open(path.c_str(), flags)) {
        if (value_ < 0)
            throw Error(path.string() + ": " + std::strerror(errno));
    }
    ~Fd() { if (value_ >= 0) ::close(value_); }
    Fd(const Fd&) = delete;
    Fd& operator=(const Fd&) = delete;
    int get() const { return value_; }
private:
    int value_;
};

bool supported(const hiddev_devinfo& info) {
    const auto vendor = static_cast<unsigned>(info.vendor) & 0xffffU;
    const auto product = static_cast<unsigned>(info.product) & 0xffffU;
    return vendor == kAppleVendor && (product == kProDisplayXdr || product == kStudioDisplay);
}

bool isMonitor(int fd) {
    for (int index = 0; index < 16; ++index) {
        hiddev_report_info report{};
        report.report_type = HID_REPORT_TYPE_FEATURE;
        report.report_id = HID_REPORT_ID_FIRST;
        while (::ioctl(fd, HIDIOCGREPORTINFO, &report) >= 0) {
            for (unsigned fieldIndex = 0; fieldIndex < report.num_fields; ++fieldIndex) {
                hiddev_field_info field{};
                field.report_type = report.report_type;
                field.report_id = report.report_id;
                field.field_index = fieldIndex;
                if (::ioctl(fd, HIDIOCGFIELDINFO, &field) >= 0 && field.application == 0x00800001)
                    return true;
            }
            report.report_id |= HID_REPORT_ID_NEXT;
        }
        hiddev_usage_ref application{};
        application.usage_index = index;
        if (::ioctl(fd, HIDIOCAPPLICATION, &application) < 0)
            break;
        if (application.usage_code == 0x00800001)
            return true;
    }
    return false;
}

std::vector<fs::path> candidates() {
    std::vector<fs::path> result;
    for (const fs::path& directory : {fs::path{"/dev/usb"}, fs::path{"/dev"}}) {
        std::error_code ec;
        if (!fs::is_directory(directory, ec)) continue;
        for (const auto& entry : fs::directory_iterator(directory, ec)) {
            if (entry.path().filename().string().rfind("hiddev", 0) == 0)
                result.push_back(entry.path());
        }
    }
    std::sort(result.begin(), result.end());
    result.erase(std::unique(result.begin(), result.end()), result.end());
    return result;
}

std::optional<fs::path> detect() {
    for (const auto& path : candidates()) {
        try {
            Fd fd(path, O_RDONLY | O_CLOEXEC);
            hiddev_devinfo info{};
            if (::ioctl(fd.get(), HIDIOCGDEVINFO, &info) >= 0 && supported(info) && isMonitor(fd.get()))
                return path;
        } catch (const Error&) {
            // Permission errors are reported if no accessible supported device is found.
        }
    }
    return std::nullopt;
}

int rawFromPercent(int percent) {
    percent = std::clamp(percent, 0, 100);
    return kMinBrightness + percent * (kMaxBrightness - kMinBrightness) / 100;
}

int percentFromRaw(int raw) {
    raw = std::clamp(raw, kMinBrightness, kMaxBrightness);
    return (raw - kMinBrightness) * 100 / (kMaxBrightness - kMinBrightness);
}

int brightness(const fs::path& path, std::optional<int> requested) {
    Fd fd(path, requested ? O_RDWR | O_CLOEXEC : O_RDONLY | O_CLOEXEC);
    hiddev_devinfo info{};
    if (::ioctl(fd.get(), HIDIOCGDEVINFO, &info) < 0)
        throw Error("Cannot identify " + path.string() + ": " + std::strerror(errno));
    // Product identity is sufficient here. Full monitor-interface discovery is
    // intentionally reserved for detect(), keeping interactive writes fast.
    if (!supported(info))
        throw Error(path.string() + " is not a supported Apple display");
    if (::ioctl(fd.get(), HIDIOCINITREPORT, nullptr) < 0)
        throw Error("Cannot initialize HID reports: " + std::string(std::strerror(errno)));

    hiddev_usage_ref usage{};
    usage.report_type = HID_REPORT_TYPE_FEATURE;
    usage.report_id = kBrightnessReport;
    usage.field_index = 0;
    usage.usage_index = 0;
    usage.usage_code = kBrightnessUsage;
    hiddev_report_info report{};
    report.report_type = HID_REPORT_TYPE_FEATURE;
    report.report_id = kBrightnessReport;
    report.num_fields = 1;

    if (requested) {
        usage.value = rawFromPercent(*requested);
        if (::ioctl(fd.get(), HIDIOCSUSAGE, &usage) < 0 || ::ioctl(fd.get(), HIDIOCSREPORT, &report) < 0)
            throw Error("Cannot set brightness: " + std::string(std::strerror(errno)));
        return std::clamp(*requested, 0, 100);
    }
    if (::ioctl(fd.get(), HIDIOCGUSAGE, &usage) < 0 || ::ioctl(fd.get(), HIDIOCGREPORT, &report) < 0)
        throw Error("Cannot read brightness: " + std::string(std::strerror(errno)));
    return percentFromRaw(usage.value);
}

int parsePercent(const std::string& value) {
    std::size_t consumed = 0;
    int parsed;
    try { parsed = std::stoi(value, &consumed); }
    catch (...) { throw Error("Brightness must be an integer from 0 to 100"); }
    if (consumed != value.size() || parsed < 0 || parsed > 100)
        throw Error("Brightness must be an integer from 0 to 100");
    return parsed;
}

void usage(const char* program) {
    std::cout << "Usage: " << program << " [--device PATH] [--get | --set PERCENT | --detect]\n";
}
} // namespace

int main(int argc, char** argv) {
    try {
        std::optional<fs::path> device;
        std::optional<int> set;
        bool detectOnly = false;
        for (int i = 1; i < argc; ++i) {
            const std::string arg = argv[i];
            if (arg == "--device" && i + 1 < argc) device = argv[++i];
            else if (arg == "--set" && i + 1 < argc) set = parsePercent(argv[++i]);
            else if (arg == "--get") set.reset();
            else if (arg == "--detect") detectOnly = true;
            else if (arg == "--self-test") {
                if (rawFromPercent(0) != 400 || rawFromPercent(100) != 60000 ||
                    percentFromRaw(400) != 0 || percentFromRaw(60000) != 100)
                    return 1;
                std::cout << "self-test passed\n";
                return 0;
            } else if (arg == "--help" || arg == "-h") { usage(argv[0]); return 0; }
            else { usage(argv[0]); return 2; }
        }
        if (!device) device = detect();
        if (!device) throw Error("No accessible Apple Pro Display XDR or Studio Display found");
        if (detectOnly) { std::cout << device->string() << '\n'; return 0; }
        std::cout << brightness(*device, set) << '\n';
        return 0;
    } catch (const Error& error) {
        std::cerr << "xdr-brightnessctl: " << error.what() << '\n';
        return 1;
    }
}
