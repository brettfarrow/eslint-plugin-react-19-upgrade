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

// Both `const { x } = ns` and `({ x } = ns)` read the same property of ns.
export function getAssignmentTarget(value: ESTree.Node): ESTree.Pattern | null {
  const parent = parentOf(value);
  if (parent?.type === "VariableDeclarator" && parent.init === value) {
    return parent.id;
  }
  if (parent?.type === "AssignmentExpression" && parent.right === value) {
    return parent.left;
  }
  return null;
}

const TYPE_WRAPPERS = new Set([
  "TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression",
  "TSTypeAssertion", "TypeCastExpression",
]);

// The outermost expression that is `node` with only type syntax around it:
// `ns as any`, `ns!` or `ns satisfies T`.
function withTypeSyntax(node: ESTree.Node): ESTree.Node {
  let current = node;
  let parent = parentOf(current);
  while (parent && TYPE_WRAPPERS.has(parent.type)) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

type UseCallback = (node: ESTree.Node, name: string | null) => void;

// Calls onUse(node, name) for each property read through the object bound by
// the declaration `node`. Reads are found from the binding's references, so
// uses above the declaration count too. Covers `ns.name`, `ns["name"]`,
// destructuring declarations and assignments, and `const alias = ns` chains,
// each with or without a type cast such as `(ns as any).name`.
// A null name means we cannot determine which properties might be read.
export function forEachNamespaceUse(
  context: Rule.RuleContext,
  node: ESTree.Node,
  onUse: UseCallback,
  seen: Set<Scope.Variable> = new Set(),
): void {
  const variables = getDeclaredVariables(context, node);
  // Functions also declare their parameters, which can even shadow the name.
  const variable =
    node.type === "FunctionExpression" || node.type === "FunctionDeclaration"
      ? variables.find((v) => v.identifiers.some((id) => id === node.id))
      : variables[0];

  if (!variable || seen.has(variable)) return;
  seen.add(variable);

  for (const { identifier } of variable.references) {
    const value = withTypeSyntax(identifier as ESTree.Node);
    const parent = parentOf(value);

    if (!parent) continue;

    if (parent.type === "MemberExpression" && parent.object === value) {
      onUse(parent, getStaticPropertyName(parent));
      continue;
    }

    const target = getAssignmentTarget(value);
    if (target?.type === "ObjectPattern") {
      for (const property of target.properties) {
        onUse(property, getStaticPatternKeyName(property));
      }
    } else if (target?.type === "Identifier") {
      if (parent.type === "VariableDeclarator") {
        forEachNamespaceUse(context, parent, onUse, seen);
      } else {
        // Reads of an existing binding after `alias = ns` may refer to a
        // different value. We cannot attribute specific properties to ns.
        onUse(parent, null);
      }
    }
  }
}

// A lookup that ignores names inherited from Object.prototype, so
// `ReactDOM.toString` is not mistaken for an entry.
// Object.hasOwn would need Node 16.9, and ESLint 7 and 8 run on older versions.
export function createLookup<T>(
  entries: Readonly<Record<string, T>>,
): (name: string | null) => T | null {
  return (name) =>
    name !== null && Object.prototype.hasOwnProperty.call(entries, name)
      ? entries[name]!
      : null;
}
