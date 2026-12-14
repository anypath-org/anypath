// Local staging and independent, read-only verification on the release runner.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { parse } from "./release-version.mjs";

const targets = [
  ["Windows-x64", "exe"],
  ["Windows-arm64", "exe"],
  ["macOS-arm64", "dmg"],
  ["macOS-x64", "dmg"],
  ["Linux-x64", "deb", "AppImage"],
  ["Linux-arm64", "deb", "AppImage"],
  ["Android-arm64", "apk"],
];
const windows = (version) => "AnyPath_" + version + "_x64-setup.exe";
export function names(version) {
  assert(parse(version), "版本号需为 X.Y.Z 或 X.Y.Z-beta.N");
  return targets.flatMap(([target, ...formats]) =>
    formats.map((format) =>
      target === "Windows-x64"
        ? windows(version)
        : "AnyPath-" + version + "-" + target + "." + format,
    ),
  );
}
export function validate(manifest, version) {
  assert.equal(manifest.version, version);
  assert.match(manifest.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(
    manifest.files.map((f) => f.name),
    names(version),
  );
  for (const f of manifest.files) {
    assert.match(f.sha256, /^[a-f0-9]{64}$/);
    assert(Number.isSafeInteger(f.size) && f.size >= 1048576);
  }
}
export function channels(manifest) {
  validate(manifest, manifest.version);
  let next = 0;
  return Object.fromEntries(
    targets.map(([target, ...formats]) => {
      const files = manifest.files
        .slice(next, next + formats.length)
        .map((f) => ({
          ...f,
          url:
            "https://releases.anypath.org/clients/" +
            manifest.version +
            "/" +
            f.name,
        }));
      next += formats.length;
      return [target.toLowerCase(), { ...manifest, target, files }];
    }),
  );
}
export function sums(manifest) {
  return manifest.files.map((f) => f.sha256 + "  " + f.name + "\n").join("");
}
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function main() {
  const { version } = JSON.parse(readFileSync("package.json"));
  const [mode, dir, date] = process.argv.slice(2);
  const pinned = "docs/releases/v" + version + ".json";
  const output = "bin/verified/" + version;
  if (mode === "stage") {
    const files = names(version).map((name) => {
      const data = readFileSync(join(dir, name));
      return { name, size: data.length, sha256: digest(data) };
    });
    const manifest = { version, date, files };
    validate(manifest, version);
    const json = (data) => JSON.stringify(data, null, 2) + "\n";
    const text = json(manifest);
    writeFileSync(pinned, text, { flag: "wx" });
    writeFileSync(join(dir, "release.json"), text);
    writeFileSync(join(dir, "SHA256SUMS.txt"), sums(manifest));
    for (const [target, entry] of Object.entries(channels(manifest)))
      writeFileSync(join(dir, target + ".json"), json(entry));
    return;
  }
  assert.equal(mode, "verify");
  const manifest = JSON.parse(readFileSync(pinned));
  validate(manifest, version);
  mkdirSync(output, { recursive: true });
  async function get(name) {
    const response = await fetch(
      "https://releases.anypath.org/clients/" + version + "/" + name,
      { redirect: "error", signal: AbortSignal.timeout(120000) },
    );
    assert.equal(response.status, 200, name);
    return Buffer.from(await response.arrayBuffer());
  }
  const published = await get("release.json");
  assert.deepEqual(JSON.parse(published), manifest);
  assert.equal((await get("SHA256SUMS.txt")).toString(), sums(manifest));
  for (const [target, entry] of Object.entries(channels(manifest)))
    assert.deepEqual(JSON.parse(await get(target + ".json")), entry);
  for (const f of manifest.files) {
    const data = await get(f.name);
    assert.equal(data.length, f.size);
    assert.equal(digest(data), f.sha256, f.name);
    if (f.name === windows(version))
      assert(data.equals(readFileSync(join(output, f.name))));
    else writeFileSync(join(output, f.name), data);
    console.log(f.name, "OK");
  }
  writeFileSync(join(output, "release.json"), published);
  writeFileSync(join(output, "SHA256SUMS.txt"), sums(manifest));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
