// tests/exhaustive.mts
//
// Checks a property of a rule on every input within small bounds. Each input is
// real source text, linted and fixed by ESLint itself, and the defaultProps
// checks run the code before and after the fix and compare what it returns.

import assert from "node:assert";
import { Linter } from "eslint";

import plugin from "../dist/index.js";

const linter = new Linter();

function configFor(rule: string): Linter.Config[] {
  return [
    {
      plugins: { upgrade: plugin },
      rules: { [`upgrade/${rule}`]: "error" },
    },
  ];
}

function countReports(rule: string, code: string): number {
  const messages = linter.verify(code, configFor(rule));
  for (const message of messages) assert.ok(!message.fatal, `${message.message}: ${code}`);
  return messages.length;
}

// The fixed source, or null when the rule offers no fix. A fix that does not
// parse comes back from ESLint as a fatal message.
function fix(rule: string, code: string): string | null {
  const { fixed, output, messages } = linter.verifyAndFix(code, configFor(rule));
  for (const message of messages) {
    assert.ok(!message.fatal, `${message.message}\n  before: ${code}\n  after:  ${output}`);
  }
  return fixed ? output : null;
}

// Every combination of one value per key.
function* product<T extends Record<string, readonly unknown[]>>(
  domains: T,
): Generator<{ [K in keyof T]: T[K][number] }> {
  const keys = Object.keys(domains);
  const total = keys.reduce((count, key) => count * domains[key]!.length, 1);
  for (let index = 0; index < total; index += 1) {
    let rest = index;
    const input: Record<string, unknown> = {};
    for (const key of keys) {
      const values = domains[key]!;
      input[key] = values[rest % values.length];
      rest = Math.floor(rest / values.length);
    }
    yield input as { [K in keyof T]: T[K][number] };
  }
}

function check(name: string, run: () => string): void {
  console.log(`  \u2713 ${name} (${run()})`);
}

const BOOLEANS = [false, true] as const;

console.log("exhaustive");

// -----------------------------------------------------------------------
// no-default-props: the fix keeps what the component sees
// -----------------------------------------------------------------------

type Props = Record<string, unknown>;
type Component = ((props: Props) => unknown) & { defaultProps?: Props };

// What React 18 passes to a function component. React 19 ignores defaultProps,
// so the fixed component must no longer have any.
function render(source: string, passed: Props): string {
  // `a`, `b` and `c` are module variables, so a default or a component body that
  // starts reading the wrong one gives a different result. `next()` gives
  // a new result each time it runs.
  const component = new Function(
    `"use strict"; const a = "outer a", b = "outer b", c = "outer c";
     let D = () => null, count = 0;
     const next = () => (count += 1);
     ${source}
     return C;`,
  )() as Component;

  const props: Props = { ...passed };
  for (const [key, value] of Object.entries(component.defaultProps ?? {})) {
    if (props[key] === undefined) props[key] = value;
  }

  try {
    const renders = [component(props), component(props)];
    return JSON.stringify(renders, (_key, value) =>
      typeof value === "function" ? `function returning ${value()}` : value,
    );
  } catch (error) {
    return String(error);
  }
}

const VALUES = {
  literal: (_key: string) => "1",
  undef: (_key: string) => "undefined",
  outerA: (_key: string) => "a",
  outerB: (_key: string) => "b",
  nested: (_key: string) => "{ a: [b] }",
  arrow: (_key: string) => "(a) => a ?? b",
  comma: (_key: string) => "(0, 2)",
  call: (_key: string) => "next()",
  late: (_key: string) => "late",
  absent: null,
  method: null,
} as const;

function defaultEntry(key: string, kind: keyof typeof VALUES): string | null {
  if (kind === "absent") return null;
  if (kind === "method") return `${key}() { return b; }`;
  return `${key}: ${VALUES[kind](key)}`;
}

const PATTERNS = {
  a: { absent: null, short: "a", renamed: "a: x", crossed: "a: b", ownDefault: "a = 9" },
  b: { absent: null, short: "b", ownDefault: "b = 9" },
  class: { absent: null, renamed: "class: cls" },
} as const;

const PLACEMENTS = {
  statement: (object: string) => `C.defaultProps = ${object};`,
  // Without a semicolon after the component: `;` only starts the next line.
  noSemicolons: (object: string) => `C.defaultProps = ${object}\n;[0].forEach(String)`,
  chained: (object: string) => `C.defaultProps = D.defaultProps = ${object};`,
  chainedLast: (object: string) => `D.defaultProps = C.defaultProps = ${object};`,
  conditional: (object: string) => `if (a === "") C.defaultProps = ${object};`,
  block: (object: string) => `if (a === "") { C.defaultProps = ${object}; }`,
  expression: (object: string) => `const saved = (C.defaultProps = ${object});`,
} as const;

function keysOf<T extends object>(object: T): (keyof T)[] {
  return Object.keys(object) as (keyof T)[];
}

check("the defaultProps fix never changes what a component returns", () => {
  let inputs = 0;
  let fixes = 0;

  for (const input of product({
    a: keysOf(PATTERNS.a),
    b: keysOf(PATTERNS.b),
    class: keysOf(PATTERNS.class),
    rest: BOOLEANS,
    defaultA: keysOf(VALUES),
    defaultB: keysOf(VALUES),
    defaultClass: ["absent", "literal"] as const,
    placement: keysOf(PLACEMENTS),
  })) {
    // `{ a: b, b }` declares `b` twice.
    if (input.a === "crossed" && input.b !== "absent") continue;
    // The other placements only need one default to show a difference.
    if (input.placement !== "statement" && (input.defaultA !== "literal" || input.defaultB !== "absent")) {
      continue;
    }

    const pattern = [
      PATTERNS.a[input.a],
      PATTERNS.b[input.b],
      PATTERNS.class[input.class],
      input.rest ? "...rest" : null,
    ].filter((text) => text !== null);
    const defaults = [
      defaultEntry("a", input.defaultA),
      defaultEntry("b", input.defaultB),
      defaultEntry("class", input.defaultClass),
    ].filter((text) => text !== null);

    // `a` and `b` are the component's bindings or the module's variables.
    const seen = [
      "a",
      "b",
      ...(input.a === "renamed" ? ["x"] : []),
      ...(input.class === "renamed" ? ["cls"] : []),
      ...(input.rest ? ["rest"] : []),
    ];
    const end = input.placement === "noSemicolons" ? "" : ";";
    const component = `const C = ({ ${pattern.join(", ")} }) => ({ ${seen.join(", ")} })${end}`;
    const code = [
      `let late = "early";`,
      component,
      PLACEMENTS[input.placement](`{ ${defaults.join(", ")} }`),
      `late = "late";`,
    ].join("\n");

    inputs += 1;
    const fixed = fix("no-default-props", code);
    if (fixed === null) continue;
    fixes += 1;

    assert.ok(!fixed.includes("C.defaultProps"), `left in place:\n${fixed}`);
    for (const passed of product({ a: BOOLEANS, b: BOOLEANS, class: BOOLEANS })) {
      const props: Props = {};
      for (const key of ["a", "b", "class"] as const) if (passed[key]) props[key] = "passed";
      assert.strictEqual(
        render(fixed, props),
        render(code, props),
        `with props ${JSON.stringify(props)}\n  before: ${code}\n  after:  ${fixed}`,
      );
    }
  }

  // Guards against the check passing because the rule stopped fixing.
  assert.ok(fixes > 500, `only ${fixes} inputs were fixed`);
  return `${inputs} components, ${fixes} fixed`;
});

// -----------------------------------------------------------------------
// removed APIs: each use is reported once, and supported APIs never are
// -----------------------------------------------------------------------

const MODULES = {
  "no-legacy-react-dom": { source: "react-dom", removed: "render", supported: "createPortal" },
  "no-legacy-react-dom-server": { source: "react-dom/server", removed: "renderToNodeStream", supported: "renderToString" },
  "no-legacy-react-is": { source: "react-is", removed: "isAsyncMode", supported: "isElement" },
  "no-legacy-test-utils-act": { source: "react-dom/test-utils", removed: "act", supported: "Simulate" },
} as const;

// Ways to name the export directly, given the module and the export.
const DIRECT = [
  (m: string, api: string) => `import { ${api} } from "${m}";`,
  (m: string, api: string) => `import { ${api} as x } from "${m}";`,
  (m: string, api: string) => `import { "${api}" as x } from "${m}";`,
  (m: string, api: string) => `const { ${api} } = require("${m}");`,
  (m: string, api: string) => `const { "${api}": x } = require("${m}");`,
  (m: string, api: string) => `const { ["${api}"]: x } = require("${m}");`,
  (m: string, api: string) => `const { [\`${api}\`]: x } = require("${m}");`,
  (m: string, api: string) => `require("${m}").${api};`,
  (m: string, api: string) => `require("${m}")["${api}"];`,
];

// Ways to bind the whole module to M, and to reach the export through M.
const BINDINGS = [
  (m: string) => `import M from "${m}";`,
  (m: string) => `import * as M from "${m}";`,
  (m: string) => `const M = require("${m}");`,
];
const USES = [
  (api: string) => `M.${api};`,
  (api: string) => `M["${api}"];`,
  (api: string) => `M[\`${api}\`];`,
  (api: string) => `const { ${api} } = M;`,
  (api: string) => `const { [\`${api}\`]: x } = M;`,
  (api: string) => `const { ${api}: x = null } = M;`,
  (api: string) => `let x; ({ ${api}: x } = M);`,
  (api: string) => `const N = M; N.${api};`,
  (api: string) => `const N = M; const O = N; const { ${api} } = O;`,
];

check("each use of a removed API is reported once, and no supported one is", () => {
  let inputs = 0;
  for (const rule of keysOf(MODULES)) {
    const { source, removed, supported } = MODULES[rule];
    for (const [api, expected] of [[removed, 1], [supported, 0]] as const) {
      const programs = [
        ...DIRECT.map((write) => write(source, api)),
        ...BINDINGS.flatMap((bind) =>
          USES.flatMap((use) => [
            `${bind(source)} ${use(api)}`,
            // a use above the declaration
            `function f() { ${use(api)} } ${bind(source)}`,
          ]),
        ),
      ];
      for (const code of programs) {
        inputs += 1;
        assert.strictEqual(countReports(rule, code), expected, `${rule}: ${code}`);
      }
    }
  }
  return `${inputs} programs`;
});

// -----------------------------------------------------------------------
// act import rewrite: same bindings, same quotes
// -----------------------------------------------------------------------

const TEST_UTILS = "react-dom/test-utils";
const SPECIFIERS = [
  "act",
  "act as A",
  "QactQ as B",
  "render",
  "render as R",
  "Qa-bQ as AB",
  "default as D",
] as const;

// Every binding the imports in `code` create, as `local <- imported @ source`.
function readBindings(code: string): string[] {
  const bindings: string[] = [];
  const collector: Linter.Config = {
    plugins: {
      test: {
        rules: {
          collect: {
            create: () => ({
              ImportDeclaration(node) {
                for (const spec of node.specifiers) {
                  const imported =
                    spec.type === "ImportDefaultSpecifier"
                      ? "default"
                      : spec.type === "ImportNamespaceSpecifier"
                        ? "*"
                        : spec.imported.type === "Identifier"
                          ? spec.imported.name
                          : spec.imported.value;
                  bindings.push(`${spec.local.name} <- ${imported} @ ${node.source.value}`);
                }
              },
            }),
          },
        },
      },
    },
    rules: { "test/collect": "error" },
  };
  const messages = linter.verify(code, [collector]);
  assert.deepStrictEqual(messages, [], code);
  return bindings.sort();
}

check("the act import fix keeps every binding and the quote style", () => {
  let inputs = 0;
  const slots = [null, ...SPECIFIERS] as const;

  for (const input of product({
    rule: ["no-legacy-test-utils-act", "no-legacy-test-utils"] as const,
    quote: ["'", '"'] as const,
    withDefault: BOOLEANS,
    first: slots,
    second: slots,
    third: slots,
  })) {
    const named = [input.first, input.second, input.third].filter((spec) => spec !== null);
    // Each set of specifiers once per order, with no binding declared twice.
    if (input.first === null && named.length > 0) continue;
    if (input.second === null && input.third !== null) continue;
    if (new Set(named).size !== named.length) continue;
    if (!named.some((spec) => spec.includes("act"))) continue;

    const { quote } = input;
    const clause = `${input.withDefault ? "TU, " : ""}{ ${named.join(", ")} }`;
    const code = `import ${clause} from Q${TEST_UTILS}Q;`.replaceAll("Q", quote);

    inputs += 1;
    const fixed = fix(input.rule, code);
    assert.ok(fixed !== null, `not fixed: ${code}`);
    assert.deepStrictEqual(
      readBindings(fixed),
      readBindings(code)
        .map((binding) => binding.replace(`<- act @ ${TEST_UTILS}`, "<- act @ react"))
        .sort(),
      `before: ${code}\nafter:  ${fixed}`,
    );
    assert.ok(!fixed.includes(quote === '"' ? "'" : '"'), `quotes changed: ${fixed}`);
  }
  return `${inputs} imports`;
});
