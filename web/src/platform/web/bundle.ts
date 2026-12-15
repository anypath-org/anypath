import { parse, serialize, type DefaultTreeAdapterTypes as Tree } from "parse5";

const images: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};
const remote = (ref: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(ref);

// Author tool: folds the files a web view's index.html refers to into the
// document, since a package is one signed document and loads nothing else.
// `read` returns a file of the plugin directory as bytes.
export function bundle(html: string, read: (path: string) => Uint8Array) {
  const doc = parse(html);
  const file = (ref: string) => {
    if (ref.startsWith("/") || ref.split(/[\\/]/).includes(".."))
      throw Error("只能引用插件目录内的文件：" + ref);
    return read(ref.replace(/[?#].*$/, ""));
  };
  const text = (ref: string) => new TextDecoder().decode(file(ref));
  const walk = (node: Tree.ParentNode) => {
    for (const child of node.childNodes) {
      if (!("tagName" in child)) continue;
      const at = (name: string) => child.attrs.find((a) => a.name === name);
      const drop = (...names: string[]) =>
        (child.attrs = child.attrs.filter((a) => !names.includes(a.name)));
      const fill = (value: string) =>
        (child.childNodes = [
          { nodeName: "#text", value, parentNode: child } as Tree.TextNode,
        ]);
      const src = at("src")?.value;
      if (child.tagName === "script" && src !== undefined) {
        if (remote(src)) throw Error("不能引用远程脚本：" + src);
        if (at("type")?.value === "module")
          throw Error("模块脚本请先用构建工具合并为单个文件：" + src);
        const code = text(src);
        if (/<\/script/i.test(code))
          throw Error(src + " 含有 </script，无法内联");
        drop("src", "defer", "async");
        fill(code);
      } else if (
        child.tagName === "link" &&
        at("rel")?.value === "stylesheet" &&
        at("href") &&
        !remote(at("href")!.value)
      ) {
        const css = text(at("href")!.value);
        if (/<\/style/i.test(css)) throw Error("样式含有 </style，无法内联");
        child.tagName = child.nodeName = "style";
        child.attrs = [];
        fill(css);
      } else if (child.tagName === "img" && src && !remote(src)) {
        const type =
          images[
            src
              .replace(/[?#].*$/, "")
              .split(".")
              .pop()!
          ];
        if (!type) throw Error("不支持的图片类型：" + src);
        at("src")!.value =
          `data:${type};base64,` + Buffer.from(file(src)).toString("base64");
      }
      walk(child);
    }
  };
  walk(doc);
  return serialize(doc);
}
