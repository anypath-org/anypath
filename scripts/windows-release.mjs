import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { channel as channelOf } from "./release-version.mjs";
const config = JSON.parse(
  readFileSync("web/src-tauri/tauri.windows.conf.json"),
);
const updater = config.plugins.updater;
const fileName = (version) => "AnyPath_" + version + "_x64-setup.exe";
// Stable releases live in /updates/windows/ and are also offered from the beta
// directory. Beta releases only go to /updates/windows-beta/.
export function manifest(version, signature, channel = channelOf(version)) {
  if (channel === "stable" && channelOf(version) !== "stable")
    throw Error("正式渠道不接受测试版");
  const dir = channel === "beta" ? "../windows-beta/" : "./";
  const base = new URL(dir, updater.endpoints[0]);
  const url = new URL(fileName(version), base).href;
  return { version, platforms: { "windows-x86_64": { url, signature } } };
}
export function verify(bytes, signature, version) {
  const tmp = mkdtempSync(join(tmpdir(), "anypath-release-"));
  try {
    const file = join(tmp, "installer.exe");
    writeFileSync(file, bytes);
    writeFileSync(file + ".minisig", Buffer.from(signature, "base64"));
    writeFileSync(file + ".pub", Buffer.from(updater.pubkey, "base64"));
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
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version } = JSON.parse(readFileSync("package.json"));
  const file = process.argv[2];
  if (!file || !file.endsWith("/" + fileName(version)))
    throw Error("安装包名称或版本错误");
  const bytes = readFileSync(file);
  const signature = readFileSync(file + ".sig", "utf8").trim();
  verify(bytes, signature, version);
  writeFileSync(
    join(dirname(file), "latest.json"),
    JSON.stringify(manifest(version, signature), null, 2) + "\n",
  );
  writeFileSync(
    file + ".sha256",
    createHash("sha256").update(bytes).digest("hex") +
      "  " +
      fileName(version) +
      "\n",
  );
}
