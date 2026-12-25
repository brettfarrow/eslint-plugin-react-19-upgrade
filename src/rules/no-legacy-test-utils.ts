// src/rules/no-legacy-test-utils.ts

import type * as ESTree from "estree";
import {
  TEST_UTILS_SOURCE as SOURCE,
  createActImportFix,
  isActSpecifier,
} from "./utils/act-import";
import type { PluginRule } from "./utils/compat";
import { parentOf } from "./utils/compat";
import {
  getImportedName,
  getStaticPatternKeyName,
  getStaticPropertyName,
  isRequireOf,
} from "./utils/module-usage";

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow importing from 'react-dom/test-utils' (removed in React 19); import 'act' from 'react' and use '@testing-library/react' for other utilities",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noTestUtilsAct:
        "'act' must be imported from 'react' in React 19, not 'react-dom/test-utils'.",
      noTestUtilsRemoved:
        "'{{name}}' from 'react-dom/test-utils' is removed in React 19. Use '@testing-library/react' or another modern testing utility instead.",
      noTestUtilsModule:
        "'react-dom/test-utils' is removed in React 19. Import 'act' from 'react'; use '@testing-library/react' for other utilities.",
    },
    fixable: "code",
    schema: [],
    ruleId: "no-legacy-test-utils",
    hasSuggestions: true,
  },
  create(context) {
    // `act` moves to "react"; every other export is gone in React 19.
    function reportName(node: ESTree.Node, name: string) {
      if (name === "act") {
        context.report({ node, messageId: "noTestUtilsAct" });
      } else {
        context.report({
          node,
          messageId: "noTestUtilsRemoved",
          data: { name },
        });
      }
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== SOURCE) return;

        if (node.specifiers.length === 0) {
          context.report({ node, messageId: "noTestUtilsModule" });
          return;
        }

        const actSpecs: ESTree.ImportSpecifier[] = [];
        const otherSpecs: ESTree.ImportDeclaration["specifiers"] = [];

        for (const spec of node.specifiers) {
          if (spec.type === "ImportSpecifier" && isActSpecifier(spec)) {
            actSpecs.push(spec);
          } else {
            otherSpecs.push(spec);
            if (spec.type === "ImportSpecifier") {
              context.report({
                node: spec,
                messageId: "noTestUtilsRemoved",
                data: { name: String(getImportedName(spec)) },
              });
            } else {
              context.report({ node: spec, messageId: "noTestUtilsModule" });
            }
          }
        }

        const [onlyActSpec] = actSpecs;
        if (!onlyActSpec) return;

        context.report({
          node: actSpecs.length === 1 ? onlyActSpec : node,
          messageId: "noTestUtilsAct",
          fix: createActImportFix(node, actSpecs, otherSpecs),
        });
      },

      CallExpression(node) {
        if (!isRequireOf(node, SOURCE)) return;

        const parent = parentOf(node);

        if (parent?.type === "MemberExpression" && parent.object === node) {
          const name = getStaticPropertyName(parent);
          if (name !== null) {
            reportName(parent, name);
          } else {
            context.report({ node: parent, messageId: "noTestUtilsModule" });
          }
          return;
        }

        if (parent?.type === "VariableDeclarator" && parent.init === node) {
          if (parent.id.type === "ObjectPattern") {
            let reported = false;
            for (const property of parent.id.properties) {
              const name = getStaticPatternKeyName(property);
              if (name !== null) {
                reportName(property, name);
              } else {
                context.report({ node: property, messageId: "noTestUtilsModule" });
              }
              reported = true;
            }
            if (!reported) {
              context.report({ node: parent, messageId: "noTestUtilsModule" });
            }
            return;
          }

          context.report({ node: parent, messageId: "noTestUtilsModule" });
          return;
        }

        context.report({ node, messageId: "noTestUtilsModule" });
      },
    };
  },
};

export = rule;
