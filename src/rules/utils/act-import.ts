// src/rules/utils/act-import.ts
//
// The fix shared by no-legacy-test-utils-act and no-legacy-test-utils: move
// `act` specifiers out of an import from "react-dom/test-utils" into an import
// from "react", keeping the remaining specifiers where they were.

import type { Rule } from "eslint";
import type * as ESTree from "estree";
import { quoteOf } from "./compat";
import { getImportedName } from "./module-usage";

export const TEST_UTILS_SOURCE = "react-dom/test-utils";

type Specifier = ESTree.ImportDeclaration["specifiers"][number];

export function isActSpecifier(spec: ESTree.ImportSpecifier): boolean {
  return getImportedName(spec) === "act";
}

function specifierToText(spec: ESTree.ImportSpecifier): string {
  if (spec.local.name === getImportedName(spec)) {
    return spec.local.name;
  }
  // Keep string-literal names quoted: `import { "a-b" as ab }`.
  const imported =
    spec.imported.type === "Literal" ? spec.imported.raw : spec.imported.name;
  return `${imported} as ${spec.local.name}`;
}

function rebuildImport(
  specs: Specifier[],
  source: string,
  quote: string,
): string {
  const parts: string[] = [];
  const defaultSpec = specs.find((s) => s.type === "ImportDefaultSpecifier");
  const namespaceSpec = specs.find((s) => s.type === "ImportNamespaceSpecifier");
  const named = specs.filter((s) => s.type === "ImportSpecifier");

  if (defaultSpec) parts.push(defaultSpec.local.name);
  if (namespaceSpec) parts.push(`* as ${namespaceSpec.local.name}`);
  if (named.length) {
    parts.push(`{ ${named.map(specifierToText).join(", ")} }`);
  }

  return `import ${parts.join(", ")} from ${quote}${source}${quote};`;
}

export function createActImportFix(
  node: ESTree.ImportDeclaration,
  actSpecs: ESTree.ImportSpecifier[],
  otherSpecs: Specifier[],
): Rule.ReportFixer {
  const quote = quoteOf(node.source);
  const actText = actSpecs.map(specifierToText).join(", ");
  const newReactImport = `import { ${actText} } from ${quote}react${quote};`;

  return (fixer) => {
    if (otherSpecs.length === 0) {
      return fixer.replaceText(node, newReactImport);
    }
    const rebuilt = rebuildImport(otherSpecs, TEST_UTILS_SOURCE, quote);
    return fixer.replaceText(node, `${newReactImport}\n${rebuilt}`);
  };
}
