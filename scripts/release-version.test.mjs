import assert from "node:assert/strict";
import {
  parse,
  compare,
  channel,
  core,
  versionCode,
} from "./release-version.mjs";

for (const v of ["1.0.9", "1.0.10-beta.1", "1.0.10-beta.98", "0.0.1"])
  assert(parse(v), v);
for (const v of [
  "1.0.9-rc.1",
  "1.0.9-beta.0",
  "1.0.9-beta",
  "1.0.9.1",
  "1.0.9-beta.99",
  "01.0.9",
  "1.0.9-beta.01",
  "1.0",
  "v1.0.9",
  "1.0.9 ",
])
  assert.equal(parse(v), null, v);
const ordered = [
  "1.0.8",
  "1.0.9-beta.1",
  "1.0.9-beta.2",
  "1.0.9-beta.10",
  "1.0.9",
  "1.0.10-beta.1",
  "1.0.10",
  "1.1.0",
];
for (let i = 1; i < ordered.length; i++) {
  assert(compare(ordered[i], ordered[i - 1]) > 0, ordered[i]);
  assert(compare(ordered[i - 1], ordered[i]) < 0, ordered[i]);
  assert(versionCode(ordered[i]) > versionCode(ordered[i - 1]), ordered[i]);
}
assert.equal(compare("1.0.9", "1.0.9"), 0);
assert.throws(() => compare("1.0.9-rc.1", "1.0.9"));
assert.equal(channel("1.0.9"), "stable");
assert.equal(channel("1.0.9-beta.3"), "beta");
assert.equal(core("1.0.9-beta.3"), "1.0.9");
assert.equal(versionCode("1.0.9"), 100000999);
assert.equal(versionCode("1.0.10-beta.1"), 100001001);
// Larger than every code derived from the previous major*1e6+minor*1e3+patch.
assert(versionCode("1.0.9-beta.1") > 1000008);
assert(versionCode("20.999.999") <= 2100000000);
assert.throws(() => versionCode("21.0.0"));
console.log("版本格式、顺序和原生版本号通过");
