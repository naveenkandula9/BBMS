import { readdir, readFile } from "node:fs/promises";
import { relative, join } from "node:path";
import ts from "typescript";
import { catalog } from "../frontend/src/lib/translations.ts";

const root = "frontend/src";
const attributes = new Set([
  "label",
  "placeholder",
  "title",
  "aria-label",
  "confirm",
]);
const technical = new Set(["BBMS", "API", "MySQL", "PDF", "CSV"]);
const candidates = new Map();
const unboundText = new Map();

async function scanDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await scanDirectory(path);
    else if (entry.name.endsWith(".tsx")) await scanFile(path);
  }
}

async function scanFile(path) {
  const contents = await readFile(path, "utf8");
  const file = ts.createSourceFile(
    path,
    contents,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  function record(value, node) {
    const text = value.replace(/\s+/g, " ").trim();
    if (!/[a-zA-Z]/.test(text) || technical.has(text) || catalog[text]) return;
    const location = file.getLineAndCharacterOfPosition(node.getStart(file));
    const list = candidates.get(text) ?? [];
    list.push(
      `${relative(".", path).replaceAll("\\", "/")}:${location.line + 1}`,
    );
    candidates.set(text, list);
  }
  function visit(node) {
    if (ts.isJsxText(node)) {
      record(node.text, node);
      const text = node.text.replace(/\s+/g, " ").trim();
      const parent = node.parent;
      const translated =
        ts.isJsxElement(parent) &&
        parent.openingElement.tagName.getText(file) === "Text";
      if (/[a-zA-Z]/.test(text) && !technical.has(text) && !translated) {
        const location = file.getLineAndCharacterOfPosition(
          node.getStart(file),
        );
        const list = unboundText.get(text) ?? [];
        list.push(
          `${relative(".", path).replaceAll("\\", "/")}:${location.line + 1}`,
        );
        unboundText.set(text, list);
      }
    }
    if (
      ts.isJsxAttribute(node) &&
      attributes.has(node.name.getText(file)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      record(node.initializer.text, node);
    ts.forEachChild(node, visit);
  }
  visit(file);
}

await scanDirectory(root);
console.log(`Catalog keys: ${Object.keys(catalog).length}`);
console.log(`Uncatalogued static JSX candidates: ${candidates.size}`);
console.log(`Static JSX text outside the Text component: ${unboundText.size}`);
console.log(
  "The scan does not cover dynamic expressions, backend messages or translation accuracy.",
);
for (const [text, locations] of [...candidates.entries()].sort(([a], [b]) =>
  a.localeCompare(b),
))
  console.log(`${JSON.stringify(text)}\t${locations.join(", ")}`);
if (process.argv.includes("--unbound")) {
  console.log("\nStatic JSX text outside the Text component:");
  for (const [text, locations] of [...unboundText.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  ))
    console.log(`${JSON.stringify(text)}\t${locations.join(", ")}`);
}
if (process.argv.includes("--strict") && (candidates.size || unboundText.size))
  process.exitCode = 1;
