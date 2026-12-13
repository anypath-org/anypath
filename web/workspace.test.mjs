import assert from "node:assert/strict";
import {
  normalize,
  invite,
  parseInvitation,
  remember,
  readList,
} from "./src/platform/workspaces.ts";
const one = {
  origin: "https://demo.example.org",
  name: "家里的电脑",
  pair: true,
};
assert.equal(normalize(" https://DEMO.example.org:443/ "), one.origin);
assert.deepEqual(parseInvitation(invite(one)), { ...one, pair: false });
for (const bad of [
  "http://test.example",
  "https://a:pw@example.org",
  "https://tauri.localhost",
  "https://test.example/path",
  "https://test.example/#token",
  "https://test.example/a/..",
  "https://test.example?key=1",
  "https://test.example#",
  "https://test.example\\",
])
  assert.throws(() => normalize(bad), bad);
for (const bad of [
  invite(one) + "&pair=true",
  invite(one) + "&server=x",
  invite(one) + "#x",
  "anypath://join?server=http://example.org",
  "anypath://other?server=https://example.org",
])
  assert.throws(() => parseInvitation(bad));
const old = readList(null, one.origin);
assert.equal(old.spaces.length, 1);
assert.equal(old.last, "");
const next = remember(old, one);
assert.deepEqual(next.spaces, [one]);
assert.equal(remember(next, { ...one, name: "家庭" }).spaces.length, 1);
assert.equal(readList("invalid", null).spaces.length, 0);
console.log("workspace validation passed");
