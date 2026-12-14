// Release versions: stable X.Y.Z or beta X.Y.Z-beta.N (N 1-98). See docs/decisions/0007.
import { pathToFileURL } from "node:url";

const pattern =
  /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})(?:-beta\.([1-9]\d?))?$/;
export function parse(version) {
  const m = typeof version === "string" && version.match(pattern);
  if (!m) return null;
  const beta = m[4] ? Number(m[4]) : null;
  if (beta === 99) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], beta };
}
function strict(version) {
  const v = parse(version);
  if (!v) throw Error("版本号需为 X.Y.Z 或 X.Y.Z-beta.N：" + version);
  return v;
}
export function compare(a, b) {
  const x = strict(a),
    y = strict(b);
  return (
    x.major - y.major ||
    x.minor - y.minor ||
    x.patch - y.patch ||
    (x.beta ?? 99) - (y.beta ?? 99)
  );
}
export const channel = (version) =>
  strict(version).beta === null ? "stable" : "beta";
export function core(version) {
  const v = strict(version);
  return v.major + "." + v.minor + "." + v.patch;
}
export function versionCode(version) {
  const v = strict(version);
  const code =
    (v.major * 1000000 + v.minor * 1000 + v.patch) * 100 + (v.beta ?? 99);
  if (code > 2100000000) throw Error("版本号超出 Android versionCode 范围");
  return code;
}

// CLI for shell scripts: check | channel | newer A B (exit 0 when A > B).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === "check") strict(a);
  else if (cmd === "channel") console.log(channel(a));
  else if (cmd === "newer") process.exitCode = compare(a, b) > 0 ? 0 : 1;
  else throw Error("用法：release-version.mjs check|channel|newer");
}
