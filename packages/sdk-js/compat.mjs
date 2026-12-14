import { readFileSync } from "node:fs";
import {
  systems,
  architectures,
  validate,
  incompatibility,
} from "../../web/src/platform/sdk.ts";
const [file, version, platform, arch] = process.argv.slice(2);
if (
  !file ||
  !version ||
  !/^\d+\.\d+\.\d+(-beta\.[1-9]\d?)?$/.test(version) ||
  (platform && !systems.includes(platform)) ||
  (arch && !architectures.includes(arch))
)
  throw Error("用法 compat.mjs manifest.json 1.0.7 [android arm64]");
const manifest = validate(JSON.parse(readFileSync(file, "utf8")));
let count = 0;
for (const os of platform ? [platform] : systems) {
  for (const cpu of os === "web"
    ? ["unknown"]
    : arch
      ? [arch]
      : architectures) {
    const reason = incompatibility(manifest, {
      platform: os,
      arch: cpu,
      version,
    });
    console.log(os, cpu, reason || "兼容");
    if (!reason) count++;
  }
}
if (!count) process.exitCode = 1;
