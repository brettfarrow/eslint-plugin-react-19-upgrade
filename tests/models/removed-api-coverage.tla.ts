// Model of how the removed-API rules find uses of a module's exports, driving
// the real rules: no-legacy-react-dom, no-legacy-react-dom-server,
// no-legacy-react-is and no-legacy-test-utils-act.
//
// Input: one way of binding the module, one way of reaching the export through
// that binding, and an export that is removed or still present. Property: the
// rule reports exactly once for a removed export and never for a present one.
// ESLint's traversal is modeled by calling each visitor on every node of its
// type, and scope analysis by getDeclaredVariables returning the binding's
// references.
import dom from "../../dist/rules/no-legacy-react-dom.js";
import server from "../../dist/rules/no-legacy-react-dom-server.js";
import reactIs from "../../dist/rules/no-legacy-react-is.js";
import act from "../../dist/rules/no-legacy-test-utils-act.js";

type Rule = "dom" | "server" | "is" | "act";
// How the module is bound:
//  named        import { api } from "m"
//  namedLit     import { "api" as x } from "m"
//  default      import M from "m"
//  ns           import * as M from "m"
//  reqId        const M = require("m")
//  reqDestr     const { api } = require("m")
//  reqDestrLit  const { "api": x } = require("m")
//  reqMember    require("m").api
//  reqComputed  require("m")["api"]
type Form = "named" | "namedLit" | "default" | "ns" | "reqId" | "reqDestr" | "reqDestrLit" | "reqMember" | "reqComputed";
// How a namespace binding M reaches the export:
//  member       M.api
//  computed     M["api"]
//  destructure  const { api } = M
//  alias        const M2 = M; M2.api
type Use = "member" | "computed" | "destructure" | "alias";

let which: Rule;
let form: Form;
let use: Use;
let removed: boolean;

const SOURCES = { dom: "react-dom", server: "react-dom/server", is: "react-is", act: "react-dom/test-utils" };
const REMOVED = { dom: "render", server: "renderToNodeStream", is: "isAsyncMode", act: "act" };
const PRESENT = { dom: "createPortal", server: "renderToString", is: "isElement", act: "Simulate" };
const RULES = { dom, server, is: reactIs, act };

const isNamespaceForm = () => form === "default" || form === "ns" || form === "reqId";

const reports = (): number => {
  const src = (SOURCES as any)[which];
  const api = removed ? (REMOVED as any)[which] : (PRESENT as any)[which];
  const id = (name: string) => ({ type: "Identifier", name });
  const lit = (value: string) => ({ type: "Literal", value });
  const req = () => ({ type: "CallExpression", callee: id("require"), arguments: [lit(src)] });
  const prop = (key: any) => ({ type: "Property", computed: false, key, value: id("x") });

  const imports: any[] = [];
  const declarators: any[] = [];
  const members: any[] = [];
  let binding: any = null; // node whose declared variable is the namespace M
  const refs: any[] = [];
  let aliasDeclarator: any = null; // `const M2 = M`
  const aliasRefs: any[] = [];

  if (form === "named") {
    imports.push({ type: "ImportDeclaration", source: lit(src), specifiers: [{ type: "ImportSpecifier", imported: id(api), local: id(api) }] });
  } else if (form === "namedLit") {
    imports.push({ type: "ImportDeclaration", source: lit(src), specifiers: [{ type: "ImportSpecifier", imported: lit(api), local: id("x") }] });
  } else if (form === "default" || form === "ns") {
    binding = { type: form === "default" ? "ImportDefaultSpecifier" : "ImportNamespaceSpecifier", local: id("M") };
    imports.push({ type: "ImportDeclaration", source: lit(src), specifiers: [binding] });
  } else if (form === "reqId") {
    binding = { type: "VariableDeclarator", id: id("M"), init: req() };
    declarators.push(binding);
  } else if (form === "reqDestr") {
    declarators.push({ type: "VariableDeclarator", id: { type: "ObjectPattern", properties: [prop(id(api))] }, init: req() });
  } else if (form === "reqDestrLit") {
    declarators.push({ type: "VariableDeclarator", id: { type: "ObjectPattern", properties: [prop(lit(api))] }, init: req() });
  } else if (form === "reqMember") {
    members.push({ type: "MemberExpression", computed: false, object: req(), property: id(api) });
  } else {
    members.push({ type: "MemberExpression", computed: true, object: req(), property: lit(api) });
  }

  if (binding) {
    const ref = id("M") as any;
    refs.push({ identifier: ref });
    if (use === "member" || use === "computed") {
      const m = { type: "MemberExpression", computed: use === "computed", object: ref, property: use === "computed" ? lit(api) : id(api) };
      ref.parent = m;
      members.push(m);
    } else if (use === "destructure") {
      const d = { type: "VariableDeclarator", id: { type: "ObjectPattern", properties: [prop(id(api))] }, init: ref };
      ref.parent = d;
      declarators.push(d);
    } else {
      const d = { type: "VariableDeclarator", id: id("M2"), init: ref };
      ref.parent = d;
      declarators.push(d);
      const ref2 = id("M2") as any;
      const m2 = { type: "MemberExpression", computed: false, object: ref2, property: id(api) };
      ref2.parent = m2;
      members.push(m2);
      aliasDeclarator = d;
      aliasRefs.push({ identifier: ref2 });
    }
  }

  let count = 0;
  const getDeclaredVariables = (node: any) =>
    node === binding
      ? [{ name: "M", references: refs }]
      : node === aliasDeclarator
        ? [{ name: "M2", references: aliasRefs }]
        : [];
  const context = { sourceCode: { getDeclaredVariables }, report: () => { count += 1; } };
  const visitors = (RULES as any)[which].create(context);
  for (const n of imports) visitors.ImportDeclaration(n);
  for (const n of declarators) visitors.VariableDeclarator(n);
  for (const n of members) visitors.MemberExpression(n);
  return count;
};

// Each (form, use) pair is checked once: `use` matters only for namespaces.
const relevant = () => isNamespaceForm() || use === "member";

export const reportsRemovedExactlyOnce = () => !relevant() || !removed || reports() === 1;
export const neverReportsPresentApi = () => !relevant() || removed || reports() === 0;
