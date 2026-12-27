// src/rules/utils/act-import.ts
//
// The fix shared by no-legacy-test-utils-act and no-legacy-test-utils: move
// `act` specifiers out of an import from "react-dom/test-utils" into an import
// from "react", keeping the remaining specifiers where they were.

import type { Rule } from "eslint";
import type * as ESTree from "estree";
import { getSourceCode, quoteOf } from "./compat";
import { getImportedName } from "./module-usage";

export const TEST_UTILS_SOURCE = "react-dom/test-utils";

type Specifier = ESTree.ImportDeclaration["specifiers"][number];
type ImportKind = "value" | "type" | "typeof";

type TypedImportDeclaration = ESTree.ImportDeclaration & {
  importKind?: ImportKind;
};

type TypedImportSpecifier = ESTree.ImportSpecifier & {
  importKind?: ImportKind;
};

export function isActSpecifier(spec: ESTree.ImportSpecifier): boolean {
  return getImportedName(spec) === "act";
}

function specifierToText(spec: TypedImportSpecifier): string {
  const prefix = spec.importKind === "type" ? "type " : "";
  if (spec.local.name === getImportedName(spec)) {
    return `${prefix}${spec.local.name}`;
  }
  // Keep string-literal names quoted: `import { "a-b" as ab }`.
  const imported =
    spec.imported.type === "Literal"
      ? (spec.imported.raw ?? JSON.stringify(spec.imported.value))
      : spec.imported.name;
  return `${prefix}${imported} as ${spec.local.name}`;
}

function rebuildImport(
  specs: Specifier[],
  source: string,
  quote: string,
  keyword: string,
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

  return `${keyword} ${parts.join(", ")} from ${quote}${source}${quote};`;
}

export function createActImportFix(
  context: Rule.RuleContext,
  node: ESTree.ImportDeclaration,
  actSpecs: ESTree.ImportSpecifier[],
  otherSpecs: Specifier[],
): Rule.ReportFixer | undefined {
  const typedNode = node as TypedImportDeclaration;
  // Empty `with {}` and `assert {}` clauses have the same AST arrays as
  // ordinary imports. Only a semicolon may follow the source in a plain import.
  const afterSource = getSourceCode(context).getTokenAfter(node.source);
  const hasUnsupportedModifier =
    typedNode.importKind === "typeof" ||
    (afterSource &&
      afterSource.range[0] < node.range![1] &&
      afterSource.value !== ";") ||
    node.specifiers.some(
      (s) =>
        s.type === "ImportSpecifier" &&
        (s as TypedImportSpecifier).importKind === "typeof",
    );

  if (hasUnsupportedModifier) {
    return undefined;
  }

  const quote = quoteOf(node.source);
  const keyword = typedNode.importKind === "type" ? "import type" : "import";
  const actText = actSpecs.map(specifierToText).join(", ");
  const newReactImport = `${keyword} { ${actText} } from ${quote}react${quote};`;

  return (fixer) => {
    if (otherSpecs.length === 0) {
      return fixer.replaceText(node, newReactImport);
    }
    const rebuilt = rebuildImport(otherSpecs, TEST_UTILS_SOURCE, quote, keyword);
    return fixer.replaceText(node, `${newReactImport}\n${rebuilt}`);
  };
}
