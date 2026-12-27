// src/rules/no-legacy-context.ts

import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";

// Babel's parser emits `ClassProperty` where ESTree has `PropertyDefinition`.
type ClassMember = ESTree.ClassBody["body"][number] | {
  type: "ClassProperty";
  key: ESTree.Expression | ESTree.PrivateIdentifier;
};

function keyName(member: { key: ESTree.Node | null }): string | null {
  return member.key?.type === "Identifier" ? member.key.name : null;
}

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow the use of legacy context APIs in React components",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#removed-removing-legacy-context",
    },
    messages: {
      noLegacyContext:
        "'{{name}}' uses a legacy context API that is no longer supported in React 19. Use 'React.createContext()' instead.",
      noLegacyContextTypes:
        "'{{name}}' uses a legacy contextTypes API that is no longer supported in React 19. Use 'contextType' instead.",
    },
    schema: [], // No options for this rule
    ruleId: "no-legacy-context",
    hasSuggestions: true,
  },
  create(context) {
    function checkClassBody(node: ESTree.ClassDeclaration | ESTree.ClassExpression) {
      for (const member of node.body.body as ClassMember[]) {
        if (
          member.type === "ClassProperty" ||
          member.type === "PropertyDefinition"
        ) {
          const name = keyName(member);
          if (name === "childContextTypes" || name === "contextTypes") {
            context.report({
              node: member as ESTree.Node,
              message: `'${name}' uses a legacy context API that is no longer supported in React 19. Use 'contextType' instead.`,
            });
          }
        }
        if (member.type === "MethodDefinition" && keyName(member) === "getChildContext") {
          context.report({
            node: member,
            message:
              "'getChildContext' uses a legacy context API that is no longer supported in React 19. Use 'React.createContext()' instead.",
          });
        }
      }
    }

    return {
      "ClassDeclaration:exit": checkClassBody,
      "ClassExpression:exit": checkClassBody,
    };
  },
};

export = rule;
