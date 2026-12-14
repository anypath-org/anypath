import { version } from "../../package.json";
import { bundled, windows } from "./transport";
import { systems, type Target } from "./sdk";
const arch = (window as Window & { __ANYPATH_ARCH__?: string })
  .__ANYPATH_ARCH__;
const nativeOS = (window as Window & { __ANYPATH_OS__?: Target["platform"] })
  .__ANYPATH_OS__;
export const target: Target = {
  version,
  platform: !bundled
    ? "web"
    : nativeOS && systems.includes(nativeOS)
      ? nativeOS
      : windows
        ? "windows"
        : /Android/i.test(navigator.userAgent)
          ? "android"
          : /Macintosh|Mac OS/.test(navigator.userAgent)
            ? "macos"
            : "linux",
  arch: !bundled
    ? "unknown"
    : arch === "aarch64"
      ? "arm64"
      : arch === "x86_64"
        ? "x64"
        : "unknown",
};
