import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verify, manifest } from "./windows-release.mjs";
const version = JSON.parse(readFileSync("package.json")).version;
const file = process.argv[2];
const bytes = readFileSync(file);
const signature = readFileSync(file + ".sig", "utf8").trim();
verify(bytes, signature, version);
assert.throws(() => verify(bytes, signature, "0.0.0"));
const broken = Buffer.from(bytes);
broken[0] ^= 1;
assert.throws(() => verify(broken, signature, version));
const published = manifest(version, signature);
const dir = version.includes("-beta.") ? "windows-beta" : "windows";
assert.equal(
  published.platforms["windows-x86_64"].url,
  "https://releases.anypath.org/updates/" +
    dir +
    "/AnyPath_" +
    version +
    "_x64-setup.exe",
);
assert.equal(published.version, version);
assert.equal(published.platforms["windows-x86_64"].signature, signature);
console.log(
  "Windows release signature, version, integrity and manifest passed",
);
