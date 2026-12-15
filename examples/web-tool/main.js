// 打包时本文件内联进 index.html。运行时不能加载其他脚本，也不能 eval。
const text = document.getElementById("text");
const status = document.getElementById("status");
const paint = (theme) => (document.documentElement.dataset.theme = theme);

anypath.ready.then(async () => {
  paint(anypath.theme);
  anypath.onTheme(paint);
  text.value = await anypath.storage.get();
});
document.getElementById("save").onclick = async () => {
  try {
    await anypath.storage.set(text.value);
    status.textContent = "已保存";
  } catch (e) {
    status.textContent = "未能保存：" + e.message;
  }
};
document.getElementById("copy").onclick = () =>
  anypath.request("clipboard.write", text.value).then(
    () => (status.textContent = "已复制"),
    () => (status.textContent = "未复制"),
  );
