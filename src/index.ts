// src/index.ts

import noDefaultProps from "./rules/no-default-props";
import noFactories from "./rules/no-factories";
import noImplicitRefCallbackReturn from "./rules/no-implicit-ref-callback-return";
import noLegacyContext from "./rules/no-legacy-context";
import noLegacyReactDom from "./rules/no-legacy-react-dom";
import noLegacyReactDomServer from "./rules/no-legacy-react-dom-server";
import noLegacyReactIs from "./rules/no-legacy-react-is";
import noLegacyTestUtils from "./rules/no-legacy-test-utils";
import noLegacyTestUtilsAct from "./rules/no-legacy-test-utils-act";
import noPropTypes from "./rules/no-prop-types";
import noShallowRenderer from "./rules/no-shallow-renderer";
import noStringRefs from "./rules/no-string-refs";
import type { PluginRule } from "./rules/utils/compat";

const plugin: { rules: Record<string, PluginRule> } = {
  rules: {
    "no-default-props": noDefaultProps,
    "no-prop-types": noPropTypes,
    "no-legacy-context": noLegacyContext,
    "no-string-refs": noStringRefs,
    "no-factories": noFactories,
    "no-legacy-react-dom": noLegacyReactDom,
    "no-legacy-react-dom-server": noLegacyReactDomServer,
    "no-legacy-test-utils-act": noLegacyTestUtilsAct,
    "no-legacy-test-utils": noLegacyTestUtils,
    "no-legacy-react-is": noLegacyReactIs,
    "no-shallow-renderer": noShallowRenderer,
    "no-implicit-ref-callback-return": noImplicitRefCallbackReturn,
    // equivalent but without the extra dash
    "no-defaultprops": noDefaultProps,
    "no-proptypes": noPropTypes,
  },
};

export = plugin;
