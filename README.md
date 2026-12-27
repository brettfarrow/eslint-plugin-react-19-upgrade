# eslint-plugin-react-19-upgrade

[![npm version](https://img.shields.io/npm/v/eslint-plugin-react-19-upgrade.svg)](https://www.npmjs.com/package/eslint-plugin-react-19-upgrade)
[![npm downloads](https://img.shields.io/npm/dm/eslint-plugin-react-19-upgrade.svg)](https://www.npmjs.com/package/eslint-plugin-react-19-upgrade)
[![license](https://img.shields.io/npm/l/eslint-plugin-react-19-upgrade.svg)](https://github.com/brettfarrow/eslint-plugin-react-19-upgrade/blob/main/LICENSE)
[![CI](https://github.com/brettfarrow/eslint-plugin-react-19-upgrade/actions/workflows/ci.yml/badge.svg)](https://github.com/brettfarrow/eslint-plugin-react-19-upgrade/actions/workflows/ci.yml)

An ESLint plugin to identify and fix breaking changes when upgrading React 18 to React 19

## Installation

You'll first need to install [ESLint](https://eslint.org):

```
$ npm install eslint --save-dev
```

Next, install `eslint-plugin-react-19-upgrade`:

```
$ npm install eslint-plugin-react-19-upgrade --save-dev
```

## Usage

Add `react-19-upgrade` to the plugins section of your `.eslintrc` or equivalent configuration file. You can omit the `eslint-plugin-` prefix:

```json
{
  "plugins": ["react-19-upgrade"]
}
```

Then configure the rules you want to use under the rules section.

```json
{
  "rules": {
    "react-19-upgrade/no-default-props": "error",
    "react-19-upgrade/no-prop-types": "warn",
    "react-19-upgrade/no-legacy-context": "error",
    "react-19-upgrade/no-string-refs": "error",
    "react-19-upgrade/no-factories": "error",
    "react-19-upgrade/no-legacy-react-dom": "error",
    "react-19-upgrade/no-legacy-react-dom-server": "error",
    "react-19-upgrade/no-legacy-test-utils": "error",
    "react-19-upgrade/no-legacy-react-is": "error",
    "react-19-upgrade/no-shallow-renderer": "error",
    "react-19-upgrade/no-implicit-ref-callback-return": "error"
  }
}
```

## Supported Rules

- `no-default-props`: Move `defaultProps` to default parameters in destructured props. Fixable by ESLint. The fix replaces an existing parameter default only when the `defaultProps` value cannot be `undefined`. The rule reports without a fix when it cannot safely identify the component or move the defaults. Examples include reassigned aliases, props the component does not destructure, methods (`onClick() {}`), conditional assignments, values that can change between renders (`{ id: createId() }`, or a variable that is reassigned), and expressions that would change which variable or `this` they reference (including `<this.Icon />`). The fix also skips components whose `defaultProps` may be read elsewhere in the file, including through aliases, destructuring or TypeScript casts. Check for reads in other files before you run `--fix`. Parameter defaults are evaluated on every render, so a moved object, array or function is a new value each time. Hoist it to a constant if an effect or a memoized child depends on it.
- `no-prop-types`: Avoid using `propTypes` as they are now ignored in React 19.
- `no-legacy-context`: Disallow the use of legacy context APIs in React class components.
- `no-string-refs`: Disallow the use of string refs in React components.
- `no-factories`: Disallow module pattern factories and React.createFactory.
- `no-legacy-react-dom`: Disallow removed `react-dom` APIs, however they are reached: named or string-named imports, `ReactDOM.render`, `ReactDOM["render"]`, `const { render } = ReactDOM`, aliases of the namespace, and `require("react-dom")`. Covers `render`, `hydrate`, `unmountComponentAtNode`, `findDOMNode`, plus the removed `unstable_flushControlled`, `unstable_createEventHandle`, `renderSubtreeIntoContainer`/`unstable_renderSubtreeIntoContainer`, and `unstable_runWithPriority`. Use `createRoot`/`hydrateRoot` from `react-dom/client`, or refs, instead.
- `no-legacy-react-dom-server`: Disallow `renderToNodeStream` and `renderToStaticNodeStream` from `react-dom/server`. Use `renderToPipeableStream` instead (note: different signature).
- `no-legacy-test-utils`: Disallow importing from `react-dom/test-utils`, which is removed entirely in React 19. `act` imports are rewritten to import from `react` (Fixable by ESLint); the other utilities (`Simulate`, `renderIntoDocument`, etc.) are reported with a pointer to `@testing-library/react`. Supersedes `no-legacy-test-utils-act` — enable one or the other, not both.
- `no-legacy-test-utils-act`: Move `act` imports from `react-dom/test-utils` to `react`. Fixable by ESLint. This narrower rule only flags `act` and is kept for backwards compatibility. Both test utility rules report `act` imports with attributes or assertions (even `with {}`) without autofixing them.
- `no-legacy-react-is`: Disallow `isConcurrentMode` and `isAsyncMode` from `react-is`, removed in React 19 without a replacement.
- `no-shallow-renderer`: Disallow importing `react-test-renderer/shallow`, removed in React 19. Rewritten to `react-shallow-renderer` (install it first). Fixable by ESLint.
- `no-implicit-ref-callback-return`: Disallow implicit returns in JSX ref callbacks (`ref={el => (this.el = el)}`) — React 19 treats the returned value as a cleanup function. The body is wrapped in braces (Fixable by ESLint). Only arrow expression bodies are flagged, matching the official `react/19` codemod; explicit `return` statements and function-expression refs are left alone.

### `element.ref` access

React 19 makes `ref` a regular prop, so `element.ref` becomes `element.props.ref`. This plugin does not lint for it — any sound static heuristic either misses real cases or produces false positives on valid code. Use the official React codemod instead: `npx codemod@latest react/19/replace-ref-access`.

## Development

The plugin is written in TypeScript under `src/` and compiled to CommonJS in `dist/`, which is what gets published.

```
$ npm install
$ npm run build      # compile src/ to dist/
$ npm run typecheck  # type-check src/ and tests/
$ npm test           # build, type-check, then run the tests against dist/
```

The tests run with Node's built-in TypeScript support, so Node 22.18 or later is needed to develop. The published plugin itself has no such requirement.

`tests/tests.mts` checks each rule on chosen examples. `tests/exhaustive.mts` checks a property on every input within small bounds, using ESLint's own parser and fixer:

- The `defaultProps` fix never changes what a component returns. The test runs the component before and after the fix with each combination of props.
- The removed-API rules report a removed export once, and never a supported one, for each import and access form they cover.
- The `act` import fix keeps every binding and the quote style.

These are tests over bounded inputs, not a proof. The `defaultProps` check compares values, not object identity.
