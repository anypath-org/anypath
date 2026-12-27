import { t } from "../../i18n";
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";

// Parse without a browser document. Pass only explicit inert attributes to React.
const tags = new Set(
  "div span p strong b i em small code pre br h2 h3 h4 ul ol li label input textarea button output".split(
    " ",
  ),
);
const styles = new Set(
  "display gap padding margin borderRadius fontSize fontWeight color backgroundColor textAlign flexDirection alignItems justifyContent flexWrap whiteSpace".split(
    " ",
  ),
);
export type Part =
  | string
  | {
      tag: string;
      style: Record<string, string>;
      name?: string;
      placeholder?: string;
      action?: string;
      value?: string;
      children: Part[];
    };

export function parseView(html: string, css: string) {
  if (typeof html !== "string" || html.length > 24576)
    throw Error(t("页面过大"));
  const classes = new Map<string, Record<string, string>>();
  for (const [, name, list] of css.matchAll(
    /\.([a-zA-Z][\w-]*)\s*\{([^{}]*)\}/g,
  )) {
    const declarations: Record<string, string> = {};
    for (const rule of list.split(";")) {
      const [key, raw] = rule.split(":");
      const prop = key.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const value = raw?.trim();
      if (
        styles.has(prop) &&
        value &&
        /^[a-zA-Z#0-9 .%-]{1,48}$/.test(value) &&
        !/-\d|\d{4,}(?:px|%)|\d(?:em|rem|vh|vw|cm|in|pt)/i.test(value)
      )
        declarations[prop] = value;
    }
    classes.set(name, declarations);
  }
  let count = 0;
  function part(node: Tree.ChildNode, depth: number): Part[] {
    if (depth > 14 || ++count > 320) throw Error(t("界面过于复杂"));
    if (node.nodeName === "#text" && "value" in node) return [node.value];
    if (!("tagName" in node) || !tags.has(node.tagName)) return [];
    const attr = (key: string) => node.attrs.find((a) => a.name === key)?.value;
    const style = {};
    for (const name of (attr("class") ?? "").split(/\s+/).slice(0, 8))
      Object.assign(style, classes.get(name));
    return [
      {
        tag: node.tagName,
        style,
        action: attr("data-action")?.slice(0, 64),
        name: attr("name")?.slice(0, 64),
        placeholder: attr("placeholder")?.slice(0, 160),
        value: attr("value"),
        children: node.childNodes.flatMap((child) => part(child, depth + 1)),
      },
    ];
  }
  return parseFragment(html).childNodes.flatMap((n) => part(n, 0));
}
