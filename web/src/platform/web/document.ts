import { t } from "../../i18n.ts";
import { parse, serialize, type DefaultTreeAdapterTypes as Tree } from "parse5";

// The only scripts a web view runs are the ones in its signed package. Each
// is allowed by digest, so code fetched or built at run time never executes
// (docs/decisions/0010-web-view-plugins.md).
const policy = (scripts: string[]) =>
  [
    "default-src 'none'",
    "script-src " + (scripts.join(" ") || "'none'"),
    "style-src 'unsafe-inline'",
    "img-src https: data: blob:",
    "media-src https: data: blob:",
    "font-src data:",
    "connect-src https: wss:",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

async function digest(text: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return "'sha256-" + btoa(String.fromCharCode(...new Uint8Array(hash))) + "'";
}
const element = (tagName: string, attrs: Tree.Element["attrs"]) =>
  ({
    nodeName: tagName,
    tagName,
    attrs,
    namespaceURI: "http://www.w3.org/1999/xhtml",
    childNodes: [],
    parentNode: null,
  }) as unknown as Tree.Element;

// Returns the document to load in the frame: the package markup with the
// content policy and the host bridge placed before everything else.
export async function prepare(html: string, bridge: string) {
  const doc = parse(html);
  const scripts: string[] = [bridge];
  let head: Tree.Element | undefined;
  const walk = (node: Tree.ParentNode) => {
    node.childNodes = node.childNodes.filter((child) => {
      if (!("tagName" in child)) return true;
      const attr = (name: string) =>
        child.attrs.find((a) => a.name === name)?.value;
      if (child.tagName === "head") head ??= child;
      if (child.tagName === "script") {
        if (attr("src") !== undefined) throw Error(t("插件不能引用外部脚本"));
        scripts.push(
          child.childNodes.map((n) => ("value" in n ? n.value : "")).join(""),
        );
      }
      // The frame keeps the document it was given.
      if (child.tagName === "base") return false;
      if (child.tagName === "meta" && attr("http-equiv") !== undefined)
        return false;
      walk(child);
      return true;
    });
  };
  walk(doc);
  if (!head) throw Error(t("插件页面无效"));
  const meta = element("meta", [
    { name: "http-equiv", value: "Content-Security-Policy" },
    { name: "content", value: policy(await Promise.all(scripts.map(digest))) },
  ]);
  const boot = element("script", []);
  boot.childNodes = [
    { nodeName: "#text", value: bridge, parentNode: boot } as Tree.TextNode,
  ];
  for (const node of [meta, boot]) node.parentNode = head;
  head.childNodes.unshift(meta, boot);
  return serialize(doc);
}
