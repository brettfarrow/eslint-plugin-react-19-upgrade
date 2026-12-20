// src/rules/no-legacy-react-is.ts

import type * as ESTree from "estree";
import type { PluginRule } from "./utils/compat";
import {
  createLookup,
  forEachNamespaceUse,
  getImportedName,
  getStaticPatternKeyName,
  getStaticPropertyName,
  isRequireOf,
} from "./utils/module-usage";

const SOURCE = "react-is";

const REMOVED_APIS: Readonly<Record<string, string>> = {
  isConcurrentMode: "noIsConcurrentMode",
  isAsyncMode: "noIsAsyncMode",
};

const getMessageId = createLookup(REMOVED_APIS);

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow 'isConcurrentMode' and 'isAsyncMode' from 'react-is' (removed in React 19)",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noIsConcurrentMode:
        "'isConcurrentMode' from 'react-is' is removed in React 19 without a replacement.",
      noIsAsyncMode:
        "'isAsyncMode' from 'react-is' is removed in React 19 without a replacement.",
    },
    schema: [],
    ruleId: "no-legacy-react-is",
    hasSuggestions: true,
  },
  create(context) {
    function reportApi(node: ESTree.Node, apiName: string | null) {
      const messageId = getMessageId(apiName);
      if (messageId) context.report({ node, messageId });
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== SOURCE) return;

        for (const spec of node.specifiers) {
          if (spec.type === "ImportSpecifier") {
            reportApi(spec, getImportedName(spec));
          } else {
            forEachNamespaceUse(context, spec, reportApi);
          }
        }
      },

      VariableDeclarator(node) {
        if (!isRequireOf(node.init, SOURCE)) return;

        if (node.id.type === "Identifier") {
          forEachNamespaceUse(context, node, reportApi);
        } else if (node.id.type === "ObjectPattern") {
          for (const property of node.id.properties) {
            reportApi(property, getStaticPatternKeyName(property));
          }
        }
      },

      MemberExpression(node) {
        if (isRequireOf(node.object, SOURCE)) {
          reportApi(node, getStaticPropertyName(node));
        }
      },
    };
  },
};

export = rule;
