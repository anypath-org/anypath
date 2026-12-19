// Release of the standalone device program (openspec/changes/agent-self-update).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  agentTargets,
  agentName,
  agentManifest,
  channelDirs,
  checkPackage,
} from "./agent-release.mjs";

assert.deepEqual(Object.keys(agentTargets), ["linux-x86_64", "linux-aarch64"]);
assert.equal(
  agentName("linux-x86_64", "1.0.10-beta.34"),
  "anypath-agent-1.0.10-beta.34-linux-x64",
);
assert.equal(
  agentName("linux-aarch64", "1.0.10"),
  "anypath-agent-1.0.10-linux-arm64",
);
assert.throws(() => agentName("windows-x86_64", "1.0.10"));
assert.deepEqual(channelDirs("beta"), ["windows-beta"]);
assert.deepEqual(channelDirs("stable"), ["windows"]);

const bytes = Buffer.from("program");
const m = agentManifest(
  "1.0.10-beta.34",
  "linux-x86_64",
  "c2ln",
  bytes,
  "beta",
  "https://releases.example/updates",
);
assert.deepEqual(m, {
  version: "1.0.10-beta.34",
  url: "https://releases.example/updates/windows-beta/anypath-agent-1.0.10-beta.34-linux-x64",
  signature: "c2ln",
  size: 7,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});
assert.throws(() =>
  agentManifest("1.0.10-beta.34", "linux-x86_64", "c2ln", bytes, "stable"),
);

// Signatures must come from the given key and name the version.
const tmp = mkdtempSync(join(tmpdir(), "agent-release-"));
try {
  const key = join(tmp, "k"),
    pub = join(tmp, "k.pub"),
    file = join(tmp, "anypath-agent");
  execFileSync("minisign", ["-G", "-W", "-s", key, "-p", pub], {
    stdio: "ignore",
  });
  writeFileSync(file, bytes);
  const sign = (version) => {
    execFileSync(
      "minisign",
      [
        "-S",
        "-s",
        key,
        "-m",
        file,
        "-t",
        `timestamp:1\tfile:x\tversion:${version}`,
      ],
      { stdio: "ignore" },
    );
    return readFileSync(file + ".minisig").toString("base64");
  };
  const pubkey = readFileSync(pub).toString("base64");
  checkPackage(bytes, sign("1.0.10-beta.34"), "1.0.10-beta.34", pubkey);
  assert.throws(() =>
    checkPackage(bytes, sign("1.0.10-beta.33"), "1.0.10-beta.34", pubkey),
  );
  assert.throws(() =>
    checkPackage(
      Buffer.from("other"),
      sign("1.0.10-beta.34"),
      "1.0.10-beta.34",
      pubkey,
    ),
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("agent-release: ok");
