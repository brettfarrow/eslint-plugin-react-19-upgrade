// src/rules/no-legacy-react-dom.ts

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

const SOURCE = "react-dom";

const REMOVED_APIS: Readonly<Record<string, string>> = {
  render: "noRender",
  hydrate: "noHydrate",
  unmountComponentAtNode: "noUnmountComponentAtNode",
  findDOMNode: "noFindDOMNode",
  unstable_flushControlled: "noUnstableFlushControlled",
  unstable_createEventHandle: "noUnstableCreateEventHandle",
  unstable_renderSubtreeIntoContainer: "noUnstableRenderSubtreeIntoContainer",
  renderSubtreeIntoContainer: "noRenderSubtreeIntoContainer",
  unstable_runWithPriority: "noUnstableRunWithPriority",
};

const getMessageId = createLookup(REMOVED_APIS);

const rule: PluginRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow react-dom APIs removed in React 19 (render, hydrate, unmountComponentAtNode, findDOMNode, and the removed unstable_* APIs)",
      url: "https://react.dev/blog/2024/04/25/react-19-upgrade-guide#new-deprecations",
    },
    messages: {
      noRender:
        "'ReactDOM.render' is removed in React 19. Import 'createRoot' from 'react-dom/client' and call 'createRoot(container).render(element)' instead.",
      noHydrate:
        "'ReactDOM.hydrate' is removed in React 19. Import 'hydrateRoot' from 'react-dom/client' and call 'hydrateRoot(container, element)' instead.",
      noUnmountComponentAtNode:
        "'ReactDOM.unmountComponentAtNode' is removed in React 19. Hold on to the root returned by 'createRoot' and call 'root.unmount()' instead.",
      noFindDOMNode:
        "'ReactDOM.findDOMNode' is removed in React 19. Attach a ref to the DOM node you need instead.",
      noUnstableFlushControlled:
        "'ReactDOM.unstable_flushControlled' is removed in React 19 without a replacement.",
      noUnstableCreateEventHandle:
        "'ReactDOM.unstable_createEventHandle' is removed in React 19 without a replacement.",
      noUnstableRenderSubtreeIntoContainer:
        "'ReactDOM.unstable_renderSubtreeIntoContainer' is removed in React 19 without a replacement. Consider 'createPortal' from 'react-dom'.",
      noRenderSubtreeIntoContainer:
        "'ReactDOM.renderSubtreeIntoContainer' is removed in React 19 without a replacement. Consider 'createPortal' from 'react-dom'.",
      noUnstableRunWithPriority:
        "'ReactDOM.unstable_runWithPriority' is removed in React 19 without a replacement.",
    },
    schema: [],
    ruleId: "no-legacy-react-dom",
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
