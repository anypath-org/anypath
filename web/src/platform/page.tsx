import { Shortcuts } from "../shortcuts";
import type { Manifest } from "./sdk";

// Never pass callbacks or session objects to a package. These components
// render verified descriptors only.
export function PluginPage({
  manifest,
}: {
  manifest: Extract<Manifest, { view: "page" }>;
}) {
  return (
    <>
      {manifest.blocks.map((block, i) => {
        switch (block.type) {
          case "shortcuts":
            return <Shortcuts key={i} preset={block} />;
          case "text":
            return (
              <article key={i}>
                <h2>{block.title}</h2>
                <p>{block.body}</p>
              </article>
            );
        }
      })}
    </>
  );
}
