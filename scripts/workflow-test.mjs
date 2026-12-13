import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve("node_modules/@fission-ai/openspec/bin/openspec.js");
const cwd = mkdtempSync(join(tmpdir(), "anypath-workflow-"));
const name = "check-shared-tasks";
const change = join(cwd, "openspec/changes", name);
function run(...args) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, OPENSPEC_TELEMETRY: "0" },
  });
}
const apply = () =>
  JSON.parse(run("instructions", "apply", "--change", name, "--json"));
try {
  for (const skill of [
    "openspec-propose",
    "openspec-apply-change",
    "openspec-archive-change",
    "openspec-verify-change",
    "test-driven-development",
    "systematic-debugging",
    "verification-before-completion",
  ]) {
    assert.ok(
      readFileSync(`.agents/skills/${skill}/SKILL.md`, "utf8").includes(
        "name: " + skill,
      ),
    );
  }
  mkdirSync(join(cwd, "openspec/changes/archive"), { recursive: true });
  mkdirSync(join(cwd, "openspec/specs"));
  copyFileSync("openspec/config.yaml", join(cwd, "openspec/config.yaml"));
  run("new", "change", name);
  mkdirSync(join(change, "specs/probe"), { recursive: true });
  const write = (path, body) => writeFileSync(join(change, path), body);
  write(
    "proposal.md",
    "## Why\n验证任务状态可跨会话读取。\n\n## What Changes\n新增隔离检查。\n\n## Capabilities\n### New Capabilities\n- `probe`: 读取测试任务。\n\n## Impact\n只影响临时目录。\n",
  );
  write("design.md", "## Context\n用一份任务清单模拟两次执行。\n");
  write(
    "specs/probe/spec.md",
    `# Spec Delta

## Purpose
在临时目录验证工具能够从单一清单读取进度，更新任务并归档需求，确保正式项目目录不受到测试数据和测试任务的影响。

## ADDED Requirements

### Requirement: 进度读取
工具 SHALL 从任务清单读取完成状态。

#### Scenario: 完成任务
- **WHEN** 唯一任务已勾选
- **THEN** 剩余任务为零
`,
  );
  const task = "## 1. 验证\n- [ ] 1.1 读取 tasks.md 并确认任务总数为 1\n";
  write("tasks.md", task);
  run("validate", name, "--strict", "--no-interactive");
  const before = apply();
  assert.match(JSON.stringify(before.operationGuidance), /Superpowers/);
  assert.equal(before.progress.total, 1);
  assert.equal(before.progress.remaining, 1);
  assert.equal(before.contextFiles.tasks.length, 1);
  assert.equal(before.contextFiles.tasks[0], join(change, "tasks.md"));
  write("tasks.md", task.replace("[ ]", "[x]"));
  assert.equal(apply().progress.remaining, 0);
  run("archive", name, "--yes");
  assert.match(
    readFileSync(join(cwd, "openspec/specs/probe/spec.md"), "utf8"),
    /进度读取/,
  );
  assert.equal(JSON.parse(run("list", "--json")).changes.length, 0);
  run("validate", "--all", "--strict", "--no-interactive");
  console.log("临时变更、任务进度、规范合并与归档均通过。");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
