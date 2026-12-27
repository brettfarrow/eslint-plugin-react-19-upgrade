// src/rules/no-shallow-renderer.ts

import type { PluginRule } from "./utils/compat";
import { quoteOf } from "./utils/compat";
import { isRequireOf } from "./utils/module-usage";

const SOURCE = "react-test-renderer/shallow";
const REPLACEMENT = "react-shallow-renderer";

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow importing 'react-test-renderer/shallow' (removed in React 19); install and import 'react-shallow-renderer' directly",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noShallowRenderer:
        "'react-test-renderer/shallow' is removed in React 19. Install 'react-shallow-renderer' and import it directly.",
    },
    fixable: "code",
    schema: [],
    ruleId: "no-shallow-renderer",
    hasSuggestions: true,
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== SOURCE) return;

        const quote = quoteOf(node.source);
        context.report({
          node,
          messageId: "noShallowRenderer",
          fix(fixer) {
            return fixer.replaceText(
              node.source,
              `${quote}${REPLACEMENT}${quote}`,
            );
          },
        });
      },

      CallExpression(node) {
        if (!isRequireOf(node, SOURCE)) return;

        const sourceNode = node.arguments[0]!;
        const quote = quoteOf(sourceNode.type === "Literal" ? sourceNode : null);
        context.report({
          node,
          messageId: "noShallowRenderer",
          fix(fixer) {
            return fixer.replaceText(
              sourceNode,
              `${quote}${REPLACEMENT}${quote}`,
            );
          },
        });
      },
    };
  },
};

export = rule;
