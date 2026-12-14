const { on, storage, request, render, escape, template } = anypath;
function show(text, message) {
  if (text.length > 4000)
    return anypath.notice("内容超过 4000 个字符，已保留原有输入。");
  render(
    template
      .replace("</output>", () => escape(message) + "</output>")
      .replace("</textarea>", () => escape(text) + "</textarea>"),
  );
}
show(storage.get(), storage.get() ? "已恢复草稿" : "");
on("tidy", ({ text }) =>
  show(
    text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .join("\n"),
    "已清除空行",
  ),
);
on("json", ({ text }) => {
  try {
    show(JSON.stringify(JSON.parse(text), null, 2), "已格式化");
  } catch {
    show(text, "JSON 格式有误，请检查后再试");
  }
});
on("save", ({ text }) => {
  if (text.length <= 4000) storage.set(text);
  show(text, "草稿已保存");
});
on("copy", ({ text }) =>
  request("clipboard.write", text, (ok) => {
    if (ok) show(text, "已复制");
  }),
);
for (const [action, op] of [
  ["paste", "clipboard.read"],
  ["file", "file.pick"],
  ["scan", "qr.scan"],
]) {
  on(action, () =>
    request(op, "", (value) => {
      if (value !== null) show(value, "已导入，请确认后再保存");
    }),
  );
}
