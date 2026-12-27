// src/rules/no-prop-types.ts

import type { Rule } from "eslint";
import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";
import { getFilename, parentOf } from "./utils/compat";
import { isRequireOf } from "./utils/module-usage";

function getFilenameBase(context: Rule.RuleContext): string {
  const filename = getFilename(context);
  return filename.split("/").pop()!.split("\\").pop()!.split(".")[0]!;
}

function getEnclosingClassName(node: ESTree.Node): string {
  let current = parentOf(node);

  while (current) {
    if (current.type === "ClassDeclaration" || current.type === "ClassExpression") {
      if (current.id) {
        return current.id.name;
      }

      const parent = parentOf(current);
      if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
        return parent.id.name;
      }

      return "<anonymous>";
    }

    current = parentOf(current);
  }

  return "<anonymous>";
}

function isPropTypesKey(key: ESTree.Node | null | undefined): boolean {
  if (!key) return false;
  if (key.type === "Identifier") return key.name === "propTypes";
  if (key.type === "Literal") return key.value === "propTypes";
  return false;
}

// `PropertyDefinition`, or Babel's equivalent `ClassProperty`.
interface ClassPropertyNode extends ESTree.BaseNode {
  static: boolean;
  computed: boolean;
  key: ESTree.Expression | ESTree.PrivateIdentifier;
}

const rule: PluginRule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow the use of propTypes in React components",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#removed-proptypes-and-defaultprops",
    },
    messages: {
      propTypesDisallowed:
        "'propTypes' should not be used in '{{name}}' as they are no longer supported in React 19.",
      propTypesImportDisallowed:
        "'prop-types' should not be imported in '{{name}}' as they are no longer supported in React 19.",
    },
    schema: [],
    ruleId: "no-prop-types",
    hasSuggestions: true,
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value === "prop-types") {
          const name = getFilenameBase(context);
          for (const specifier of node.specifiers) {
            context.report({
              node: specifier,
              messageId: "propTypesImportDisallowed",
              data: { name },
            });
          }
        }
      },
      CallExpression(node) {
        if (isRequireOf(node, "prop-types")) {
          context.report({
            node,
            messageId: "propTypesImportDisallowed",
            data: { name: getFilenameBase(context) },
          });
        }
      },
      AssignmentExpression(node) {
        const left = node.left;
        if (
          left.type === "MemberExpression" &&
          !left.computed &&
          left.property.type === "Identifier" &&
          left.property.name === "propTypes" &&
          left.object.type === "Identifier" &&
          /^[A-Z]/.test(left.object.name)
        ) {
          context.report({
            node,
            messageId: "propTypesDisallowed",
            data: { name: left.object.name },
          });
        }
      },
      "ClassBody > PropertyDefinition, ClassBody > ClassProperty"(
        node: ClassPropertyNode,
      ) {
        if (node.static && !node.computed && isPropTypesKey(node.key)) {
          context.report({
            node: node as ESTree.Node,
            messageId: "propTypesDisallowed",
            data: { name: getEnclosingClassName(node as ESTree.Node) },
          });
        }
      },
    };
  },
};

export = rule;
