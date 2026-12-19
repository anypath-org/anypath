// The standalone device program for Linux servers (openspec/changes/
// agent-self-update). It is signed with the key of in-app updates and listed
// in its own manifests agent-<target>.json next to the desktop manifests;
// it never enters latest.json.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256, verify } from "./update-release.mjs";
import { channel as channelOf } from "./release-version.mjs";

export const agentTargets = {
  "linux-x86_64": { goarch: "amd64", suffix: "linux-x64" },
  "linux-aarch64": { goarch: "arm64", suffix: "linux-arm64" },
};
export const defaultBase = "https://releases.anypath.org/updates";

export function agentName(target, version) {
  const t = agentTargets[target];
  if (!t) throw Error("未知设备程序目标 " + target);
  return `anypath-agent-${version}-${t.suffix}`;
}
// Channel directories keep the names of the first, Windows-only releases.
export function channelDirs(channel) {
  return [channel === "beta" ? "windows-beta" : "windows"];
}
export function agentManifest(
  version,
  target,
  signature,
  bytes,
  channel = channelOf(version),
  base = defaultBase,
) {
  if (channel === "stable" && channelOf(version) !== "stable")
    throw Error("正式渠道不接受测试版");
  const [dir] = channelDirs(channel);
  return {
    version,
    url: `${base}/${dir}/${agentName(target, version)}`,
    signature,
    size: bytes.length,
    sha256: sha256(bytes),
  };
}
// Checks the signature and the version it is bound to.
export const checkPackage = (bytes, signature, version, pubkey) =>
  verify(bytes, signature, version, pubkey);

const json = (data) => JSON.stringify(data, null, 2) + "\n";

// node scripts/agent-release.mjs check <dir>
//   Verify the signed programs of the current version in <dir>.
// node scripts/agent-release.mjs manifests <dir> <channel> <out>
//   Write agent-<target>.json for a channel (ANYPATH_UPDATES_URL as base).
// node scripts/agent-release.mjs verify <channel>
//   Read the published manifests and programs back and verify them.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version } = JSON.parse(readFileSync("package.json"));
  const [cmd, dir, channel, out] = process.argv.slice(2);
  const base = process.env.ANYPATH_UPDATES_URL || defaultBase;
  const each = (f) =>
    Object.keys(agentTargets).map((target) => {
      const file = join(dir, agentName(target, version));
      const bytes = readFileSync(file);
      const signature = readFileSync(file + ".sig", "utf8").trim();
      return f(target, bytes, signature);
    });
  if (cmd === "check") {
    each((target, bytes, signature) => {
      checkPackage(bytes, signature, version);
      console.log(target, "签名通过");
    });
  } else if (cmd === "manifests") {
    each((target, bytes, signature) => {
      checkPackage(bytes, signature, version);
      writeFileSync(
        join(out, `agent-${target}.json`),
        json(agentManifest(version, target, signature, bytes, channel, base)),
      );
    });
  } else if (cmd === "verify") {
    const ch = dir;
    const [d] = channelDirs(ch);
    for (const target of Object.keys(agentTargets)) {
      const get = async (url) => {
        const r = await fetch(url, {
          redirect: "error",
          signal: AbortSignal.timeout(120000),
        });
        if (r.status !== 200) throw Error(url + " HTTP " + r.status);
        return Buffer.from(await r.arrayBuffer());
      };
      const m = JSON.parse(await get(`${base}/${d}/agent-${target}.json`));
      if (m.version !== version) throw Error(`${target} 清单版本 ${m.version}`);
      if (!m.url.startsWith(`${base}/${d}/`)) throw Error(target + " 地址越界");
      const bytes = await get(m.url);
      if (bytes.length !== m.size || sha256(bytes) !== m.sha256)
        throw Error(target + " 摘要不符");
      checkPackage(bytes, m.signature, version);
      console.log(target, "线上核对通过", m.url);
    }
  } else {
    console.error(
      "用法：agent-release.mjs check <dir> | manifests <dir> <channel> <out> | verify <channel>",
    );
    process.exit(2);
  }
}
