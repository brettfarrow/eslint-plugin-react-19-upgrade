// src/rules/utils/module-usage.ts
//
// Shared helpers for rules that flag removed exports of a module, however the
// module is reached: named imports, namespace or default imports, `require`
// calls, destructuring and aliases.

import type { Rule, Scope } from "eslint";
import type * as ESTree from "estree";
import { getDeclaredVariables, parentOf } from "./compat";

export function isRequireOf(
  node: ESTree.Node | null | undefined,
  source: string,
): node is ESTree.SimpleCallExpression {
  if (!node || node.type !== "CallExpression") return false;

  const [argument] = node.arguments;

  return (
    node.callee.type === "Identifier" &&
    node.callee.name === "require" &&
    node.arguments.length === 1 &&
    argument !== undefined &&
    argument.type === "Literal" &&
    argument.value === source
  );
}

// The exported name an import specifier refers to, including string names:
// `import { "a-b" as ab }`.
export function getImportedName(spec: ESTree.ImportSpecifier): string | null {
  const imported: ESTree.Identifier | ESTree.Literal = spec.imported;
  if (imported.type === "Identifier") return imported.name;
  return typeof imported.value === "string" ? imported.value : null;
}

// The property name a member expression reads when it is known statically:
// `a.b`, `a["b"]` and `` a[`b`] ``.
export function getStaticPropertyName(
  node: ESTree.MemberExpression,
): string | null {
  const property = node.property;

  if (!node.computed) {
    return property.type === "Identifier" ? property.name : null;
  }

  if (property.type === "Literal" && typeof property.value === "string") {
    return property.value;
  }

  if (property.type === "TemplateLiteral" && property.expressions.length === 0) {
    return property.quasis[0]?.value.cooked ?? null;
  }

  return null;
}

// The key a destructuring property reads when it is known statically:
// `{ a }`, `{ a: b }`, `{ "a": b }`, `{ ["a"]: b }` and `` { [`a`]: b } ``.
export function getStaticPatternKeyName(
  property: ESTree.AssignmentProperty | ESTree.RestElement,
): string | null {
  if (property.type !== "Property") return null;

  const key = property.key;

  if (!property.computed && key.type === "Identifier") return key.name;
  if (key.type === "Literal") {
    if (typeof key.value === "string") return key.value;
    if (typeof key.value === "number") return String(key.value);
  }
  if (key.type === "TemplateLiteral" && key.expressions.length === 0) {
    return key.quasis[0]?.value.cooked ?? null;
  }

  return null;
}

type UseCallback = (node: ESTree.Node, name: string) => void;

// Calls onUse(node, name) for each property read through the object bound by
// the declaration `node` (an import specifier or a variable declarator). Reads
// are found from the binding's references, so uses above the declaration
// count too. Covers `ns.name`, `ns["name"]`, `const { name } = ns` and aliases
// such as `const alias = ns; alias.name`.
export function forEachNamespaceUse(
  context: Rule.RuleContext,
  node: ESTree.Node,
  onUse: UseCallback,
  seen: Set<Scope.Variable> = new Set(),
): void {
  const [variable] = getDeclaredVariables(context, node);

  if (!variable || seen.has(variable)) return;
  seen.add(variable);

  for (const { identifier } of variable.references) {
    const parent = parentOf(identifier);

    if (!parent) continue;

    if (parent.type === "MemberExpression" && parent.object === identifier) {
      const name = getStaticPropertyName(parent);
      if (name !== null) onUse(parent, name);
      continue;
    }

    if (parent.type === "VariableDeclarator" && parent.init === identifier) {
      if (parent.id.type === "ObjectPattern") {
        for (const property of parent.id.properties) {
          const name = getStaticPatternKeyName(property);
          if (name !== null) onUse(property, name);
        }
      } else if (parent.id.type === "Identifier") {
        forEachNamespaceUse(context, parent, onUse, seen);
      }
    }
  }
}

// A lookup that ignores names inherited from Object.prototype, so
// `ReactDOM.toString` is not mistaken for an entry.
export function createLookup<T>(
  entries: Readonly<Record<string, T>>,
): (name: string | null) => T | null {
  return (name) =>
    name !== null && Object.hasOwn(entries, name) ? entries[name]! : null;
}
