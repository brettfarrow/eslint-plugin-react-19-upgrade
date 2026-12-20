// src/rules/no-default-props.ts

import type { Rule, Scope, SourceCode } from "eslint";
import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";
import { getScope, getSourceCode } from "./utils/compat";

type ObjectPatternProperty = ESTree.ObjectPattern["properties"][number];

function findVariable(
  scope: Scope.Scope | null,
  name: string,
): Scope.Variable | null {
  let currentScope = scope;

  while (currentScope) {
    const variable = currentScope.set.get(name);

    if (variable) {
      return variable;
    }

    currentScope = currentScope.upper;
  }

  return null;
}

// The node that defines the component `identifierName` refers to, following
// `const A = B` chains.
function getComponentNode(
  context: Rule.RuleContext,
  assignmentNode: ESTree.Node,
  identifierName: string,
  seen: Set<string> = new Set(),
): ESTree.Node | null {
  if (seen.has(identifierName)) {
    return null;
  }

  seen.add(identifierName);

  const scope = getScope(context, assignmentNode);
  const variable = findVariable(scope, identifierName);
  const definitionNode = variable?.defs[0]?.node as ESTree.Node | undefined;

  if (!definitionNode) {
    return null;
  }

  if (definitionNode.type === "VariableDeclarator") {
    if (!definitionNode.init) {
      return null;
    }

    if (definitionNode.init.type === "Identifier") {
      return getComponentNode(
        context,
        assignmentNode,
        definitionNode.init.name,
        seen,
      );
    }

    return definitionNode.init;
  }

  return definitionNode;
}

type FunctionNode =
  | ESTree.FunctionDeclaration
  | ESTree.FunctionExpression
  | ESTree.ArrowFunctionExpression;

function isFunctionComponentNode(
  node: ESTree.Node | null,
): node is FunctionNode {
  return (
    !!node &&
    (node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression")
  );
}

function isClassComponentNode(node: ESTree.Node | null): boolean {
  return (
    !!node &&
    (node.type === "ClassDeclaration" || node.type === "ClassExpression")
  );
}

function isSafeProperty(
  node: ESTree.Node,
): node is ESTree.Property & { kind: "init"; computed: false } {
  return node.type === "Property" && !node.computed && node.kind === "init";
}

function getPropertyKeyName(node: ESTree.Node): string | null {
  if (!isSafeProperty(node)) {
    return null;
  }

  if (node.key.type === "Identifier") {
    return node.key.name;
  }

  if (node.key.type === "Literal") {
    return String(node.key.value);
  }

  return null;
}

// defaultProps keys mapped to the source text of their values, or null when
// a key cannot be read statically.
function getDefaultPropsMap(
  node: ESTree.ObjectExpression,
  sourceCode: SourceCode,
): Record<string, string> | null {
  const defaultProps: Record<string, string> = {};

  for (const property of node.properties) {
    const keyName = getPropertyKeyName(property);

    if (!keyName || property.type !== "Property") {
      return null;
    }

    defaultProps[keyName] = sourceCode.getText(property.value);
  }

  return defaultProps;
}

function buildPropertyText(
  property: ObjectPatternProperty,
  defaultValue: string,
  sourceCode: SourceCode,
): string | null {
  if (!isSafeProperty(property)) {
    return null;
  }

  const keyText = sourceCode.getText(property.key);
  const value = property.value;

  // `{ a = 1 }` with `defaultProps = { a: 2 }`: React filled in `a` from
  // defaultProps before the component ran, so the pattern's own default never
  // applied. Keep the defaultProps value to preserve behavior.
  if (value.type === "AssignmentPattern") {
    const target = sourceCode.getText(value.left);
    return property.shorthand
      ? `${target} = ${defaultValue}`
      : `${keyText}: ${target} = ${defaultValue}`;
  }

  if (property.shorthand && value.type === "Identifier") {
    return `${keyText} = ${defaultValue}`;
  }

  if (value.type === "Identifier") {
    return `${keyText}: ${sourceCode.getText(value)} = ${defaultValue}`;
  }

  return null;
}

// Words that cannot name a binding in strict-mode code (modules and classes).
const RESERVED_WORDS = new Set([
  "arguments", "await", "break", "case", "catch", "class", "const",
  "continue", "debugger", "default", "delete", "do", "else", "enum", "eval",
  "export", "extends", "false", "finally", "for", "function", "if",
  "implements", "import", "in", "instanceof", "interface", "let", "new",
  "null", "package", "private", "protected", "public", "return", "static",
  "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void",
  "while", "with", "yield",
]);

function isValidBindingName(name: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && !RESERVED_WORDS.has(name);
}

// Every name a destructuring pattern binds, at any depth.
function collectBoundNames(
  node: ESTree.Pattern | null,
  names: Set<string> = new Set(),
): Set<string> {
  if (!node) return names;

  switch (node.type) {
    case "Identifier":
      names.add(node.name);
      break;
    case "ObjectPattern":
      for (const property of node.properties) {
        collectBoundNames(
          property.type === "RestElement" ? property.argument : property.value,
          names,
        );
      }
      break;
    case "ArrayPattern":
      for (const element of node.elements) collectBoundNames(element, names);
      break;
    case "AssignmentPattern":
      collectBoundNames(node.left, names);
      break;
    case "RestElement":
      collectBoundNames(node.argument, names);
      break;
  }

  return names;
}

function buildObjectPatternText(
  pattern: ESTree.ObjectPattern,
  defaultProps: Record<string, string>,
  sourceCode: SourceCode,
): string | null {
  const existingKeys = new Set<string>();
  const propertyTexts: string[] = [];
  let hasRest = false;

  for (const property of pattern.properties) {
    if (property.type === "RestElement") {
      hasRest = true;
      propertyTexts.push(sourceCode.getText(property));
      continue;
    }

    const keyName = getPropertyKeyName(property);

    if (!keyName) {
      return null;
    }

    existingKeys.add(keyName);

    if (Object.hasOwn(defaultProps, keyName)) {
      const propertyText = buildPropertyText(
        property,
        defaultProps[keyName]!,
        sourceCode,
      );

      if (!propertyText) {
        return null;
      }

      propertyTexts.push(propertyText);
      continue;
    }

    propertyTexts.push(sourceCode.getText(property));
  }

  const missingKeys = Object.keys(defaultProps).filter(
    (key) => !existingKeys.has(key),
  );

  if (missingKeys.length > 0) {
    // Destructuring a missing key would take it out of the rest object, which
    // used to receive it from defaultProps.
    if (hasRest) {
      return null;
    }

    // A missing key becomes a new binding: it must be a legal name and must
    // not clash with a name the pattern already binds (`{ a: b }` + `b`).
    const boundNames = collectBoundNames(pattern);
    if (
      missingKeys.some((key) => !isValidBindingName(key) || boundNames.has(key))
    ) {
      return null;
    }

    for (const key of missingKeys) {
      propertyTexts.push(`${key} = ${defaultProps[key]}`);
    }
  }

  return `{ ${propertyTexts.join(", ")} }`;
}

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Move defaultProps to default function parameters in destructured props",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#removed-proptypes-and-defaultprops",
    },
    messages: {
      defaultPropsDisallowed:
        "'defaultProps' should not be used in '{{name}}' as they are no longer supported in React 19. Use default parameters instead.",
    },
    fixable: "code",
    schema: [],
    ruleId: "no-default-props",
    hasSuggestions: true,
  },
  create(context) {
    return {
      AssignmentExpression(node) {
        const left = node.left;
        const right = node.right;

        if (
          left.type !== "MemberExpression" ||
          left.property.type !== "Identifier" ||
          left.property.name !== "defaultProps" ||
          left.object.type !== "Identifier" ||
          right.type !== "ObjectExpression"
        ) {
          return;
        }

        const componentName = left.object.name;
        const sourceCode = getSourceCode(context);
        const defaultProps = getDefaultPropsMap(right, sourceCode);
        const componentNode = getComponentNode(context, node, componentName);

        if (isClassComponentNode(componentNode)) {
          return;
        }

        context.report({
          node,
          messageId: "defaultPropsDisallowed",
          data: { name: componentName },
          fix(fixer) {
            if (!defaultProps || !isFunctionComponentNode(componentNode)) {
              return null;
            }

            const [param] = componentNode.params;

            if (
              componentNode.params.length !== 1 ||
              !param ||
              param.type !== "ObjectPattern"
            ) {
              return null;
            }

            const paramsText = buildObjectPatternText(
              param,
              defaultProps,
              sourceCode,
            );

            if (!paramsText) {
              return null;
            }

            const targetNode =
              node.parent.type === "ExpressionStatement" ? node.parent : node;

            return [
              fixer.replaceText(param, paramsText),
              fixer.remove(targetNode),
            ];
          },
        });
      },
    };
  },
};

export = rule;
