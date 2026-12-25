// src/rules/no-factories.ts

import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";
import { getDeclaredVariables, parentOf } from "./utils/compat";
import { isRequireOf } from "./utils/module-usage";

type FunctionNode =
  | ESTree.FunctionDeclaration
  | ESTree.FunctionExpression
  | ESTree.ArrowFunctionExpression;

function isUppercaseName(name: string): boolean {
  return /^[A-Z]/.test(name);
}

function getEnclosingFunction(node: ESTree.Node): FunctionNode | null {
  let current = parentOf(node);

  while (current) {
    if (
      current.type === "FunctionDeclaration" ||
      current.type === "FunctionExpression" ||
      current.type === "ArrowFunctionExpression"
    ) {
      return current;
    }

    current = parentOf(current);
  }

  return null;
}

function isLikelyReactModuleFactory(node: ESTree.Node): boolean {
  const enclosingFunction = getEnclosingFunction(node);

  if (!enclosingFunction) {
    return false;
  }

  if (
    enclosingFunction.type !== "ArrowFunctionExpression" &&
    enclosingFunction.id &&
    isUppercaseName(enclosingFunction.id.name)
  ) {
    return true;
  }

  const parent = parentOf(enclosingFunction);

  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return isUppercaseName(parent.id.name);
  }

  return false;
}

function isReactLikeObject(node: ESTree.Node | null | undefined): boolean {
  if (!node) return false;
  if (node.type === "Identifier" && node.name === "React") return true;
  return isRequireOf(node, "react");
}

function isReactCreateFactoryMemberExpression(
  node: ESTree.Node | null | undefined,
): boolean {
  return (
    !!node &&
    node.type === "MemberExpression" &&
    !node.computed &&
    isReactLikeObject(node.object) &&
    node.property.type === "Identifier" &&
    node.property.name === "createFactory"
  );
}

function getLocalName(property: ESTree.AssignmentProperty): string | null {
  if (property.value.type === "Identifier") {
    return property.value.name;
  }

  if (
    property.value.type === "AssignmentPattern" &&
    property.value.left.type === "Identifier"
  ) {
    return property.value.left.name;
  }

  return null;
}

// Local names bound to React.createFactory by this declarator, e.g.
// `const cf = React.createFactory` or `const { createFactory: cf } = React`.
function getCreateFactoryAliasNames(node: ESTree.VariableDeclarator): Set<string> {
  const names = new Set<string>();

  if (node.id.type === "Identifier") {
    if (isReactCreateFactoryMemberExpression(node.init)) {
      names.add(node.id.name);
    }
    return names;
  }

  if (node.id.type !== "ObjectPattern" || !isReactLikeObject(node.init)) {
    return names;
  }

  for (const property of node.id.properties) {
    if (property.type !== "Property" || property.computed) continue;

    const keyName =
      property.key.type === "Identifier"
        ? property.key.name
        : property.key.type === "Literal"
          ? property.key.value
          : null;

    if (keyName === "createFactory") {
      const localName = getLocalName(property);
      if (localName) names.add(localName);
    }
  }

  return names;
}

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow module pattern factories and React.createFactory",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#removed-module-pattern-factories",
    },
    messages: {
      noModulePattern:
        "Module pattern factories are removed in React 19. Use regular functions instead.",
      noCreateFactory:
        "React.createFactory is removed in React 19. Use JSX instead.",
    },
    schema: [],
    ruleId: "no-factories",
    hasSuggestions: true,
  },
  create(context) {
    return {
      ReturnStatement(node) {
        if (
          node.argument &&
          node.argument.type === "ObjectExpression" &&
          isLikelyReactModuleFactory(node)
        ) {
          const hasRenderMethod = node.argument.properties.some(
            (property) =>
              property.type === "Property" &&
              property.key.type === "Identifier" &&
              property.key.name === "render" &&
              property.value.type === "FunctionExpression",
          );

          if (hasRenderMethod) {
            context.report({
              node,
              messageId: "noModulePattern",
            });
          }
        }
      },
      ImportDeclaration(node) {
        if (node.source.value !== "react") return;

        for (const spec of node.specifiers) {
          if (
            spec.type === "ImportSpecifier" &&
            spec.imported.type === "Identifier" &&
            spec.imported.name === "createFactory"
          ) {
            context.report({
              node: spec,
              messageId: "noCreateFactory",
            });
          }
        }
      },
      VariableDeclarator(node) {
        const aliasNames = getCreateFactoryAliasNames(node);
        if (aliasNames.size === 0) return;

        // Report calls through the alias from its references, so ordinary
        // calls elsewhere in the file never need a scope lookup.
        for (const variable of getDeclaredVariables(context, node)) {
          if (!aliasNames.has(variable.name)) continue;

          for (const { identifier } of variable.references) {
            const parent = parentOf(identifier);

            if (parent?.type === "CallExpression" && parent.callee === identifier) {
              context.report({ node: parent, messageId: "noCreateFactory" });
            }
          }
        }
      },
      CallExpression(node) {
        if (isReactCreateFactoryMemberExpression(node.callee)) {
          context.report({
            node,
            messageId: "noCreateFactory",
          });
        }
      },
    };
  },
};

export = rule;
