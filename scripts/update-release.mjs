// Update manifests for every platform. Packages live next to latest.json in
// /updates/windows/ (stable) or /updates/windows-beta/ (beta); the directory
// name predates the other platforms and is kept for installed clients.
// Must match Target in web/src-tauri/update-source/src/lib.rs.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { channel as channelOf } from "./release-version.mjs";

const config = JSON.parse(
  readFileSync(
    new URL("../web/src-tauri/tauri.windows.conf.json", import.meta.url),
  ),
);
export const updater = config.plugins.updater;
const suffixes = {
  "windows-aarch64": "Windows-arm64.exe",
  "darwin-x86_64": "macOS-x64.app.tar.gz",
  "darwin-aarch64": "macOS-arm64.app.tar.gz",
  "linux-x86_64-appimage": "Linux-x64.AppImage",
  "linux-aarch64-appimage": "Linux-arm64.AppImage",
  "android-aarch64": "Android-arm64.apk",
};
export const targets = ["windows-x86_64", ...Object.keys(suffixes)];
export function packageName(target, version) {
  if (target === "windows-x86_64")
    return "AnyPath_" + version + "_x64-setup.exe";
  if (!suffixes[target]) throw Error("未知更新条目 " + target);
  return "AnyPath-" + version + "-" + suffixes[target];
}
export function channelRoot(channel) {
  const dir = channel === "beta" ? "../windows-beta/" : "./";
  return new URL(dir, updater.endpoints[0]).href;
}
// signatures maps manifest keys to Tauri signatures. A string only describes
// Windows x64, as produced by the Windows build machine.
export function manifest(version, signatures, channel = channelOf(version)) {
  if (channel === "stable" && channelOf(version) !== "stable")
    throw Error("正式渠道不接受测试版");
  const signed =
    typeof signatures === "string"
      ? { "windows-x86_64": signatures }
      : signatures;
  const base = channelRoot(channel);
  const platforms = {};
  for (const target of targets) {
    if (!(target in signed)) continue;
    const url = new URL(packageName(target, version), base).href;
    platforms[target] = { url, signature: signed[target] };
  }
  if (Object.keys(platforms).length !== Object.keys(signed).length)
    throw Error("清单包含未知更新条目");
  return { version, platforms };
}
// Checks the signature against the release key and its bound version.
export function verify(bytes, signature, version, pubkey = updater.pubkey) {
  const tmp = mkdtempSync(join(tmpdir(), "anypath-release-"));
  try {
    const file = join(tmp, "package");
    writeFileSync(file, bytes);
    writeFileSync(file + ".minisig", Buffer.from(signature, "base64"));
    writeFileSync(file + ".pub", Buffer.from(pubkey, "base64"));
    const trusted = execFileSync(
      "minisign",
      ["-Vm", file, "-p", file + ".pub", "-Q"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const bound = trusted
      .trim()
      .split("\t")
      .find((v) => v.startsWith("version:"));
    if (!updater.requireSignedVersion || bound !== "version:" + version)
      throw Error("签名版本和发布版本不一致");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

// node scripts/update-release.mjs <dir>: verify all seven signed packages in
// <dir> and write the channel manifest for the current version.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version } = JSON.parse(readFileSync("package.json"));
  const dir = process.argv[2];
  if (!dir) throw Error("用法：node scripts/update-release.mjs <目录>");
  const signatures = {};
  for (const target of targets) {
    const file = join(dir, packageName(target, version));
    const signature = readFileSync(file + ".sig", "utf8").trim();
    verify(readFileSync(file), signature, version);
    signatures[target] = signature;
    console.log(target, "签名通过");
  }
  writeFileSync(
    join(dir, "latest.json"),
    JSON.stringify(manifest(version, signatures), null, 2) + "\n",
  );
}
