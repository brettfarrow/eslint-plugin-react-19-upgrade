// src/rules/no-legacy-react-dom-server.ts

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

const SOURCE = "react-dom/server";

const REMOVED_APIS: Readonly<Record<string, string>> = {
  renderToNodeStream: "noRenderToNodeStream",
  renderToStaticNodeStream: "noRenderToStaticNodeStream",
};

const getMessageId = createLookup(REMOVED_APIS);

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow 'renderToNodeStream' and 'renderToStaticNodeStream' from 'react-dom/server' (removed in React 19)",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noRenderToNodeStream:
        "'renderToNodeStream' is removed in React 19. Use 'renderToPipeableStream' from 'react-dom/server' (note: different signature).",
      noRenderToStaticNodeStream:
        "'renderToStaticNodeStream' is removed in React 19. Use 'renderToPipeableStream' from 'react-dom/server' (note: different signature).",
    },
    schema: [],
    ruleId: "no-legacy-react-dom-server",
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
