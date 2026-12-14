// Windows x64 build output: verify the signed installer, then write its
// checksum and a single-entry manifest. The full channel manifest comes from
// scripts/update-release.mjs on the release machine.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest, packageName, sha256, verify } from "./update-release.mjs";
export { manifest, verify };
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version } = JSON.parse(readFileSync("package.json"));
  const name = packageName("windows-x86_64", version);
  const file = process.argv[2];
  if (!file || !file.endsWith("/" + name)) throw Error("安装包名称或版本错误");
  const bytes = readFileSync(file);
  const signature = readFileSync(file + ".sig", "utf8").trim();
  verify(bytes, signature, version);
  writeFileSync(
    join(dirname(file), "latest.json"),
    JSON.stringify(manifest(version, signature), null, 2) + "\n",
  );
  writeFileSync(file + ".sha256", sha256(bytes) + "  " + name + "\n");
}
