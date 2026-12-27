// src/rules/no-legacy-test-utils-act.ts

import type * as ESTree from "estree";
import {
  TEST_UTILS_SOURCE as SOURCE,
  createActImportFix,
  isActSpecifier,
} from "./utils/act-import";
import type { PluginRule } from "./utils/compat";
import {
  forEachNamespaceUse,
  getStaticPatternKeyName,
  getStaticPropertyName,
  isRequireOf,
} from "./utils/module-usage";

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow importing 'act' from 'react-dom/test-utils'; import it from 'react' instead",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noTestUtilsAct:
        "'act' must be imported from 'react' in React 19, not 'react-dom/test-utils'.",
    },
    fixable: "code",
    schema: [],
    ruleId: "no-legacy-test-utils-act",
    hasSuggestions: true,
  },
  create(context) {
    function reportAct(node: ESTree.Node, name: string | null) {
      if (name === "act") {
        context.report({ node, messageId: "noTestUtilsAct" });
      }
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== SOURCE) return;

        const actSpecs: ESTree.ImportSpecifier[] = [];
        const otherSpecs: ESTree.ImportDeclaration["specifiers"] = [];

        for (const spec of node.specifiers) {
          if (spec.type === "ImportSpecifier" && isActSpecifier(spec)) {
            actSpecs.push(spec);
          } else {
            otherSpecs.push(spec);
            if (spec.type !== "ImportSpecifier") {
              forEachNamespaceUse(context, spec, reportAct);
            }
          }
        }

        const [onlyActSpec] = actSpecs;
        if (!onlyActSpec) return;

        context.report({
          node: actSpecs.length === 1 ? onlyActSpec : node,
          messageId: "noTestUtilsAct",
          fix: createActImportFix(context, node, actSpecs, otherSpecs),
        });
      },

      VariableDeclarator(node) {
        if (!isRequireOf(node.init, SOURCE)) return;

        if (node.id.type === "Identifier") {
          forEachNamespaceUse(context, node, reportAct);
        } else if (node.id.type === "ObjectPattern") {
          for (const property of node.id.properties) {
            reportAct(property, getStaticPatternKeyName(property));
          }
        }
      },

      MemberExpression(node) {
        if (isRequireOf(node.object, SOURCE)) {
          reportAct(node, getStaticPropertyName(node));
        }
      },
    };
  },
};

export = rule;
