// Each release channel only gets its own versions, so whoever follows the beta
// channel would miss what is only in a stable release. Before a stable
// release, every platform must therefore have a beta built from the same code
// (openspec/changes/beta-update-channel, docs/decisions/0007).
//
// Next to each beta manifest <name>.json, <name>.commit holds the commit the
// package was built from. It stays on the release machine; Nginx only serves
// known file names.
//
// node scripts/beta-first.mjs <updates root> <name>...
//   Exit 1 with the reasons when the current version must not be published.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { channel, compare, core, versionCode } from "./release-version.mjs";

// Files that never end up in a package. Anything else counts as code, so an
// unknown file asks for one beta too many rather than one too few.
const ignored = [
  /\.md$/,
  /\.test\.mjs$/,
  /_test\.go$/,
  /^(\.agents|openspec|docs|deploy)\//,
  /^cmd\/server\//,
  /^scripts\/(beta-first|publish-updates|verify-channel|agent-release|sign-[a-z]+|source-files)\./,
];

const git = (args, cwd) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
  });

// The files that differ in more than the version number between two commits.
export function changed(from, fromVersion, to, toVersion, cwd = ".") {
  const text = (commit, version, file) => {
    let data;
    try {
      data = git(["show", commit + ":" + file], cwd);
    } catch {
      return null; // added or removed
    }
    return data
      .replaceAll(version, "VERSION")
      .replaceAll(core(version), "VERSION") // macOS bundleVersion
      .replaceAll(
        '"versionCode": ' + versionCode(version),
        '"versionCode": CODE',
      );
  };
  return git(["diff", "--name-only", "--no-renames", from, to], cwd)
    .split("\n")
    .filter((f) => f && !ignored.some((p) => p.test(f)))
    .filter((f) => text(from, fromVersion, f) !== text(to, toVersion, f));
}

const versionOf = (dir, name) => {
  const file = join(dir, name + ".json");
  return existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")).version
    : null;
};

// Why this version must not be published for these manifests; empty if it may.
export function problems(root, names, version, head = "HEAD", cwd = ".") {
  const beta = join(root, "windows-beta"),
    stable = join(root, "windows"),
    out = [];
  for (const name of names) {
    if (channel(version) === "beta") {
      const current = versionOf(stable, name);
      if (current && compare(version, current) <= 0)
        out.push(`${name}：正式版已是 ${current}，测试版需要更高的版本号`);
      continue;
    }
    const current = versionOf(beta, name);
    // Testers already on a later version are not left behind.
    if (current && channel(current) === "beta" && compare(current, version) > 0)
      continue;
    if (
      !current ||
      channel(current) !== "beta" ||
      core(current) !== core(version)
    ) {
      out.push(
        `${name}：测试渠道为 ${current ?? "空"}，请先发布 ${version} 的测试版`,
      );
      continue;
    }
    const file = join(beta, name + ".commit");
    if (!existsSync(file)) {
      out.push(`${name}：没有 ${current} 的构建提交记录，无法比较代码`);
      continue;
    }
    const from = readFileSync(file, "utf8").trim();
    let files;
    try {
      files = changed(from, current, head, version, cwd);
    } catch (e) {
      out.push(
        `${name}：无法与 ${current} 的提交 ${from} 比较：${String(e.stderr || e.message).trim()}`,
      );
      continue;
    }
    if (files.length)
      out.push(
        `${name}：代码与 ${current} 不同，请先发布新的测试版：${files.slice(0, 5).join("、")}${files.length > 5 ? ` 等 ${files.length} 个文件` : ""}`,
      );
  }
  return out;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [root, ...names] = process.argv.slice(2);
  if (!names.length)
    throw Error("用法：node scripts/beta-first.mjs <更新根目录> <清单名>…");
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const found = problems(root, names, version);
  if (found.length) {
    console.error("不能发布 " + version + "：\n" + found.join("\n"));
    process.exitCode = 1;
  }
}
