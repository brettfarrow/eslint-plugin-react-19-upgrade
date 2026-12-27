// src/rules/no-default-props.ts

import type { Rule, Scope, SourceCode } from "eslint";
import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";
import { getScope, getSourceCode, parentOf } from "./utils/compat";
import { forEachNamespaceUse } from "./utils/module-usage";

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

interface Component {
  // The function, class or other expression that is the component.
  node: ESTree.Node;
  // The declaration that first names it.
  declaration: ESTree.Node;
}

// Follow an alias only while each binding has a single, stable definition.
function getComponent(
  scope: Scope.Scope | null,
  identifierName: string,
  seen: Set<Scope.Variable> = new Set(),
): Component | null {
  const variable = findVariable(scope, identifierName);

  if (
    !variable ||
    seen.has(variable) ||
    variable.defs.length !== 1 ||
    variable.references.some((ref) => ref.isWrite() && !ref.init)
  ) {
    return null;
  }

  seen.add(variable);

  const declaration = variable.defs[0]!.node;

  if (declaration.type === "VariableDeclarator") {
    // `const { Item } = Menu` names a part of `Menu`, not `Menu` itself.
    if (!declaration.init || declaration.id.type !== "Identifier") {
      return null;
    }

    if (declaration.init.type === "Identifier") {
      // A `var` binding can be hoisted out of the block containing its initializer.
      const initializer = variable.references.find(
        (ref) => ref.identifier === declaration.id,
      );
      return getComponent(initializer?.from ?? null, declaration.init.name, seen);
    }

    return { node: declaration.init, declaration };
  }

  return { node: declaration, declaration };
}

// Whether the file uses the component's defaultProps anywhere but in
// `assignment`, under any of its names: `{ ...C.defaultProps }` would lose what
// the fix moves away, and a second assignment would replace it.
function usesDefaultPropsElsewhere(
  context: Rule.RuleContext,
  component: Component,
  assignment: ESTree.AssignmentExpression,
): boolean {
  let found = false;
  function checkUse(use: ESTree.Node, name: string | null) {
    // Keep the assignment when we cannot rule out another read.
    if (use !== assignment.left && (name === "defaultProps" || name === null)) {
      found = true;
    }
  }

  forEachNamespaceUse(context, component.declaration, checkUse);
  // `const C = function Inner() {}` has a separate binding inside the function.
  if (component.node.type === "FunctionExpression" && component.node.id) {
    forEachNamespaceUse(context, component.node, checkUse);
  }
  return found;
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

// Expressions that must run once, where they are written. `await` and `yield`
// belong to their own function. The others can give a new value each time they
// run, and a parameter default runs on every render.
const RUN_ONCE_TYPES = new Set([
  "AwaitExpression", "YieldExpression", "CallExpression", "NewExpression",
  "TaggedTemplateExpression", "ImportExpression", "UpdateExpression",
  "AssignmentExpression",
]);

function mustRunOnce(node: ESTree.Node, sourceCode: SourceCode): boolean {
  if (RUN_ONCE_TYPES.has(node.type)) return true;
  // A function's body runs later wherever the function is written.
  if (isFunctionComponentNode(node)) return false;

  const children = (sourceCode.visitorKeys[node.type] ?? []).flatMap(
    (key) => (node as unknown as Record<string, ESTree.Node | ESTree.Node[]>)[key],
  );
  return children.some((child) => !!child && mustRunOnce(child, sourceCode));
}

// defaultProps keys mapped to their values, or null when a key cannot be read
// statically or a value cannot be written as a parameter default.
function getDefaultPropsMap(
  node: ESTree.ObjectExpression,
  sourceCode: SourceCode,
): Map<string, ESTree.Node> | null {
  const defaultProps = new Map<string, ESTree.Node>();

  for (const property of node.properties) {
    const keyName = getPropertyKeyName(property);

    if (
      !keyName ||
      property.type !== "Property" ||
      // `onClick() {}` has no expression to use as a default.
      property.method ||
      mustRunOnce(property.value, sourceCode)
    ) {
      return null;
    }

    defaultProps.set(keyName, property.value);
  }

  return defaultProps;
}

function getDefaultText(value: ESTree.Node, sourceCode: SourceCode): string {
  const text = sourceCode.getText(value);
  // A node's text leaves out the parentheses around it, which only a comma
  // expression needs here.
  return value.type === "SequenceExpression" ? `(${text})` : text;
}

function isInside(node: ESTree.Node, container: ESTree.Node): boolean {
  return (
    node.range![0] >= container.range![0] && node.range![1] <= container.range![1]
  );
}

// Names `value` reads from the scopes around it. The result maps each name to
// whether it is read as soon as `value` is evaluated, rather than only when a
// function inside `value` runs.
function getOuterNames(
  value: ESTree.Node,
  scope: Scope.Scope,
  sourceCode: SourceCode,
): Map<string, boolean> {
  const names = new Map<string, boolean>();

  (function visit(current: Scope.Scope) {
    for (const { identifier, resolved } of current.references) {
      const isLocal = !!resolved && isInside(resolved.scope.block, value);
      if (isInside(identifier as ESTree.Node, value) && !isLocal) {
        const isImmediate = !isInside(current.variableScope.block, value);
        names.set(identifier.name, isImmediate || !!names.get(identifier.name));
      }
    }
    current.childScopes.forEach(visit);
  })(scope);

  // Only newer ESLint versions record `<Icon />` as a reference to `Icon`.
  const tokens = sourceCode.getTokens(value);
  tokens.forEach((token, index) => {
    if ((token.type as string) === "JSXIdentifier" && tokens[index - 1]?.value === "<") {
      if (!names.has(token.value)) names.set(token.value, true);
    }
  });

  return names;
}

// `this`, `super`, and `new.target` are rebound by regular functions (though
// inherited by arrow functions), so they cannot move into a non-arrow
// component's parameters.
function capturesDynamicBinding(
  node: ESTree.Node,
  sourceCode: SourceCode,
): boolean {
  if (
    node.type === "ThisExpression" ||
    (node.type === "JSXMemberExpression" &&
      node.object.type === "JSXIdentifier" &&
      node.object.name === "this") ||
    node.type === "Super" ||
    (node.type === "MetaProperty" && node.meta.name === "new")
  ) {
    return true;
  }
  if (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "StaticBlock"
  ) {
    return false;
  }

  const children = (sourceCode.visitorKeys[node.type] ?? []).flatMap(
    (key) => (node as unknown as Record<string, ESTree.Node | ESTree.Node[]>)[key],
  );
  return children.some(
    (child) => !!child && capturesDynamicBinding(child, sourceCode),
  );
}

// Expressions that cannot evaluate to `undefined`, so when they appear in
// defaultProps React 18 never fell through to a pattern's own default.
function isDefinitelyDefined(node: ESTree.Node): boolean {
  switch (node.type) {
    case "Literal":
    case "ObjectExpression":
    case "ArrayExpression":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
    case "ClassExpression":
    case "TemplateLiteral":
    case "BinaryExpression":
      return true;
    case "UnaryExpression":
      return node.operator !== "void";
    case "ConditionalExpression":
      return (
        isDefinitelyDefined(node.consequent) &&
        isDefinitelyDefined(node.alternate)
      );
    case "SequenceExpression": {
      const last = node.expressions[node.expressions.length - 1];
      return !!last && isDefinitelyDefined(last);
    }
    default:
      return (
        (node.type as string) === "JSXElement" ||
        (node.type as string) === "JSXFragment"
      );
  }
}

function isReassigned(variable: Scope.Variable | null): boolean {
  const writes = variable?.references.filter((ref) => ref.isWrite()) ?? [];
  return writes.length > 1 || writes.some((ref) => !ref.init);
}

// Whether every name in the defaults still means the same thing inside the
// component's parameter list. `{ label: name }` does not when the component has
// a `name` parameter. A variable in the component's body counts as a clash too,
// although parameter defaults cannot see it. A variable that is reassigned may
// hold another value by the time the component renders.
function keepsMeaning(
  defaultProps: Map<string, ESTree.Node>,
  componentNode: FunctionNode,
  assignmentScope: Scope.Scope,
  sourceCode: SourceCode,
): boolean {
  const componentScope = sourceCode.scopeManager.acquire(componentNode, true);
  const rebindsThis = componentNode.type !== "ArrowFunctionExpression";

  return [...defaultProps.values()].every(
    (value) =>
      (!rebindsThis || !capturesDynamicBinding(value, sourceCode)) &&
      [...getOuterNames(value, assignmentScope, sourceCode)].every(
        ([name, isImmediate]) => {
          const variable = findVariable(assignmentScope, name);
          return (
            findVariable(componentScope, name) === variable &&
            !(isImmediate && isReassigned(variable))
          );
        },
      ),
  );
}

const BLOCK_TYPES = new Set([
  "Program", "BlockStatement", "StaticBlock", "SwitchCase", "TSModuleBlock",
]);

// The block whose statement list holds `node`.
function getEnclosingBlock(node: ESTree.Node): ESTree.Node | null {
  let current: ESTree.Node | null = parentOf(node);
  while (current && !BLOCK_TYPES.has(current.type)) current = parentOf(current);
  return current;
}

// The range to delete with the assignment. Its semicolon stays when it is all
// that separates the statements around it, as in code that only writes a
// semicolon before a line that starts with `[` or `(`.
function getStatementRange(
  statement: ESTree.ExpressionStatement,
  sourceCode: SourceCode,
): [number, number] {
  const [start, end] = statement.range!;
  const before = sourceCode.getTokenBefore(statement);
  const last = sourceCode.getLastToken(statement);
  const after = sourceCode.getTokenAfter(statement);
  const needsSemicolon =
    last?.value === ";" &&
    !!before &&
    before.value !== ";" &&
    before.value !== "{" &&
    !!after &&
    /^[[(`/+\-<]/.test(after.value);

  return [start, needsSemicolon ? last.range[0] : end];
}

function buildPropertyText(
  property: ObjectPatternProperty,
  defaultValueNode: ESTree.Node,
  sourceCode: SourceCode,
): string | null {
  if (!isSafeProperty(property)) {
    return null;
  }

  const keyText = sourceCode.getText(property.key);
  const defaultValue = getDefaultText(defaultValueNode, sourceCode);
  const value = property.value;

  // `{ a = 1 }` with `defaultProps = { a: 2 }`: React filled in `a` from
  // defaultProps before the component ran, so the pattern's own default never
  // applied — unless defaultProps itself evaluated to `undefined`.
  if (value.type === "AssignmentPattern") {
    if (!isDefinitelyDefined(defaultValueNode)) {
      return null;
    }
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

function buildObjectPatternText(
  pattern: ESTree.ObjectPattern,
  defaultProps: Map<string, ESTree.Node>,
  sourceCode: SourceCode,
): string | null {
  const missingKeys = new Set(defaultProps.keys());
  const propertyTexts: string[] = [];

  for (const property of pattern.properties) {
    if (property.type === "RestElement") {
      propertyTexts.push(sourceCode.getText(property));
      continue;
    }

    const keyName = getPropertyKeyName(property);

    if (!keyName) {
      return null;
    }

    const defaultValue = defaultProps.get(keyName);

    if (!defaultValue) {
      propertyTexts.push(sourceCode.getText(property));
      continue;
    }

    missingKeys.delete(keyName);

    const propertyText = buildPropertyText(property, defaultValue, sourceCode);

    if (!propertyText) {
      return null;
    }

    propertyTexts.push(propertyText);
  }

  // The component does not destructure this prop, so whatever reads it is elsewhere:
  // the rest element, or a parent looking at `child.props`. A new binding would not
  // reach either, and could shadow a name the component's body uses.
  if (missingKeys.size > 0) {
    return null;
  }

  return `{ ${propertyTexts.join(", ")} }`;
}

// The range of `{ ... }` alone. TypeScript parsers include the type annotation
// in the pattern's own range.
function getBracesRange(
  pattern: ESTree.ObjectPattern,
  sourceCode: SourceCode,
): [number, number] {
  const closingBrace = sourceCode.getTokenAfter(
    pattern.properties[pattern.properties.length - 1] ?? sourceCode.getFirstToken(pattern)!,
    { filter: (token) => token.value === "}" },
  )!;
  return [pattern.range![0], closingBrace.range[1]];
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
          left.computed ||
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
        const component = getComponent(getScope(context, node), componentName);
        const componentNode = component?.node ?? null;

        if (isClassComponentNode(componentNode)) {
          return;
        }

        context.report({
          node,
          messageId: "defaultPropsDisallowed",
          data: { name: componentName },
          fix(fixer) {
            if (
              !defaultProps ||
              !component ||
              !isFunctionComponentNode(componentNode) ||
              usesDefaultPropsElsewhere(context, component, node)
            ) {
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

            // Only a statement of its own can be removed, and only one that runs
            // whenever the component is defined can become a default.
            const statement = node.parent;

            if (
              statement.type !== "ExpressionStatement" ||
              statement.parent !== getEnclosingBlock(componentNode) ||
              !keepsMeaning(
                defaultProps,
                componentNode,
                getScope(context, node),
                sourceCode,
              )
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

            return [
              fixer.replaceTextRange(getBracesRange(param, sourceCode), paramsText),
              fixer.removeRange(getStatementRange(statement, sourceCode)),
            ];
          },
        });
      },
    };
  },
};

export = rule;
