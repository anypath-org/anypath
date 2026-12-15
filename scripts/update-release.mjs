// Update manifests for every platform. Packages live in /updates/windows/
// (stable) or /updates/windows-beta/ (beta); the directory name predates the
// other platforms and is kept for installed clients. Each platform has its
// own manifest <target>.json and can be released alone. latest.json combines
// all of them for clients up to 1.0.10-beta.4 and custom sources; it only
// moves once every platform has reached the same version.
// Must match Target in web/src-tauri/update-source/src/lib.rs.
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { channel as channelOf, compare } from "./release-version.mjs";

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

// TARGETS limits signing, publishing and verification to some platforms.
export function selected(value = process.env.TARGETS) {
  const list = (value || "").split(/\s+/).filter(Boolean);
  if (!list.length) return targets;
  for (const t of list)
    if (!targets.includes(t)) throw Error("未知更新条目 " + t);
  return targets.filter((t) => list.includes(t));
}
const json = (data) => JSON.stringify(data, null, 2) + "\n";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
// Platform manifests a directory lacks, derived from its combined manifest.
// A platform it has no package for gets the version alone: a missing file
// makes that platform's clients fail the check instead of finding nothing.
export function seed(combined) {
  return Object.fromEntries(
    targets.map((t) => [
      t,
      {
        version: combined.version,
        platforms: combined.platforms[t] ? { [t]: combined.platforms[t] } : {},
      },
    ]),
  );
}
// The combined manifest, once every platform is at the same version.
export function combine(manifests) {
  const version = manifests[targets[0]]?.version;
  if (
    !version ||
    targets.some(
      (t) => manifests[t]?.version !== version || !manifests[t].platforms[t],
    )
  )
    return null;
  return {
    version,
    platforms: Object.fromEntries(
      targets.map((t) => [t, manifests[t].platforms[t]]),
    ),
  };
}

// node scripts/update-release.mjs <dir> [check]
//   Verify the signed packages of the selected targets in <dir> and write
//   their manifests for the current version, plus latest.json when all
//   seven are selected. With "check", compare with the files instead.
// node scripts/update-release.mjs manifests <dir> <channel> <out>
//   Write the selected targets' manifests for a channel into <out>.
// node scripts/update-release.mjs seed <dir> <out>
//   Write the platform manifests <dir> lacks, from its latest.json.
// node scripts/update-release.mjs combine <dir> <out>
//   Write <out> when the seven manifests in <dir> agree on a version newer
//   than its latest.json.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version } = JSON.parse(readFileSync("package.json"));
  const args = process.argv.slice(2);
  const signatures = (dir, check) => {
    const found = {};
    for (const target of selected()) {
      const file = join(dir, packageName(target, version));
      const signature = readFileSync(file + ".sig", "utf8").trim();
      if (check) verify(readFileSync(file), signature, version);
      found[target] = signature;
      if (check) console.log(target, "签名通过");
    }
    return found;
  };
  const files = (signed, channel) => {
    const out = {};
    for (const [target, signature] of Object.entries(signed))
      out[target + ".json"] = json(
        manifest(version, { [target]: signature }, channel),
      );
    if (Object.keys(signed).length === targets.length)
      out["latest.json"] = json(manifest(version, signed, channel));
    return out;
  };
  if (args[0] === "manifests") {
    const [, dir, channel, out] = args;
    const all = files(signatures(dir, false), channel);
    delete all["latest.json"];
    for (const [name, text] of Object.entries(all))
      writeFileSync(join(out, name), text);
  } else if (args[0] === "seed") {
    const [, dir, out] = args;
    if (existsSync(join(dir, "latest.json")))
      for (const [target, data] of Object.entries(
        seed(read(join(dir, "latest.json"))),
      ))
        if (!existsSync(join(dir, target + ".json")))
          writeFileSync(join(out, target + ".json"), json(data));
  } else if (args[0] === "combine") {
    const [, dir, out] = args;
    const manifests = Object.fromEntries(
      targets
        .filter((t) => existsSync(join(dir, t + ".json")))
        .map((t) => [t, read(join(dir, t + ".json"))]),
    );
    const combined = combine(manifests);
    const current = existsSync(join(dir, "latest.json"))
      ? read(join(dir, "latest.json")).version
      : null;
    if (combined && (!current || compare(combined.version, current) > 0))
      writeFileSync(out, json(combined));
  } else {
    const [dir, mode] = args;
    if (!dir)
      throw Error("用法：node scripts/update-release.mjs <目录> [check]");
    for (const [name, text] of Object.entries(files(signatures(dir, true)))) {
      if (mode !== "check") writeFileSync(join(dir, name), text);
      else if (readFileSync(join(dir, name), "utf8") !== text)
        throw Error(name + " 与签名不符");
    }
  }
}
