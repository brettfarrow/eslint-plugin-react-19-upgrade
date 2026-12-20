// Model of the `act` import rewrite shared by no-legacy-test-utils-act and
// no-legacy-test-utils, driving the real rules.
//
// Input: one legal `import ... from "react-dom/test-utils"` built from up to
// two specifiers (400 initial states). A third slot makes 4,000 states, which
// TLA-ts does not finish. Property: the fixed text imports exactly the same local
// bindings, `act` ones from "react" and the rest from "react-dom/test-utils",
// each under its original imported name, in legal import syntax.
import actRule from "../../dist/rules/no-legacy-test-utils-act.js";
import utilsRule from "../../dist/rules/no-legacy-test-utils.js";

type Spec =
  | "none"
  | "default" //   TU
  | "ns" //        * as NS
  | "act" //       act
  | "actAs" //     act as A
  | "actLit" //    "act" as B
  | "render" //    render
  | "renderAs" //  render as R
  | "dashLit" //   "a-b" as AB
  | "defaultAs"; // default as D

let which: "act" | "utils";
let quote: "'" | '"';
let s1: Spec;
let s2: Spec;
let s3: "none";

const SOURCE = "react-dom/test-utils";
const id = (name: string) => ({ type: "Identifier", name });
const litName = (value: string) => ({ type: "Literal", value, raw: `${quote}${value}${quote}` });

const specNode = (s: Spec): any => {
  if (s === "default") return { type: "ImportDefaultSpecifier", local: id("TU") };
  if (s === "ns") return { type: "ImportNamespaceSpecifier", local: id("NS") };
  if (s === "act") return { type: "ImportSpecifier", imported: id("act"), local: id("act") };
  if (s === "actAs") return { type: "ImportSpecifier", imported: id("act"), local: id("A") };
  if (s === "actLit") return { type: "ImportSpecifier", imported: litName("act"), local: id("B") };
  if (s === "render") return { type: "ImportSpecifier", imported: id("render"), local: id("render") };
  if (s === "renderAs") return { type: "ImportSpecifier", imported: id("render"), local: id("R") };
  if (s === "dashLit") return { type: "ImportSpecifier", imported: litName("a-b"), local: id("AB") };
  return { type: "ImportSpecifier", imported: id("default"), local: id("D") };
};

// Binding triple as text: "local<-imported@source".
const bindingOf = (s: Spec): string => {
  const n = specNode(s);
  if (s === "default") return `TU<-default@${SOURCE}`;
  if (s === "ns") return `NS<-*@${SOURCE}`;
  const imported = n.imported.type === "Literal" ? n.imported.value : n.imported.name;
  return `${n.local.name}<-${imported}@${imported === "act" ? "react" : SOURCE}`;
};

const specs = (): Spec[] => [s1, s2, s3].filter((s) => s !== "none");

// A legal ES import: default only first; namespace never with named
// specifiers; no local declared twice; the "none" slots trail.
const legalInput = () => {
  if (s1 === "none" && (s2 !== "none" || s3 !== "none")) return false;
  if (s2 === "none" && s3 !== "none") return false;
  const list = specs();
  if (list.length === 0) return false;
  if (list.slice(1).includes("default")) return false;
  const hasNs = list.includes("ns");
  const named = list.filter((s) => s !== "default" && s !== "ns");
  if (hasNs && named.length > 0) return false;
  if (list.filter((s) => s === "ns").length > 1) return false;
  const locals = list.map((s) => bindingOf(s).split("<-")[0]);
  return locals.every((l, i) => locals.indexOf(l) === i);
};

const runFix = (): string => {
  const node = {
    type: "ImportDeclaration",
    source: { type: "Literal", value: SOURCE, raw: `${quote}${SOURCE}${quote}` },
    specifiers: specs().map(specNode),
  };
  let out = "nofix";
  const context = {
    sourceCode: { getDeclaredVariables: () => [] },
    report: (d: any) => {
      if (!d.fix) return;
      const f = d.fix({ replaceText: (n: any, text: string) => ({ n, text }) });
      if (f && f.n === node) out = f.text;
    },
  };
  const rule = which === "act" ? actRule : utilsRule;
  rule.create(context).ImportDeclaration(node);
  return out;
};

// Parses `import <clause> from <q><src><q>;` into binding triples, or returns
// ["SYNTAX: ..."] when the clause is not legal.
const parseImport = (stmt: string): string[] => {
  if (!stmt.startsWith("import ") || !stmt.endsWith(";")) return [`SYNTAX: ${stmt}`];
  const fromAt = stmt.lastIndexOf(" from ");
  const clause = stmt.slice(7, fromAt);
  const src = stmt.slice(fromAt + 7, stmt.length - 2);
  const out: string[] = [];
  let rest = clause;
  let sawNs = false;
  if (!rest.startsWith("{") && !rest.startsWith("*")) {
    const comma = rest.indexOf(", ");
    const def = comma >= 0 ? rest.slice(0, comma) : rest;
    out.push(`${def}<-default@${src}`);
    rest = comma >= 0 ? rest.slice(comma + 2) : "";
  }
  if (rest.startsWith("* as ")) {
    out.push(`${rest.slice(5)}<-*@${src}`);
    sawNs = true;
    rest = "";
  }
  if (rest.startsWith("{ ")) {
    if (sawNs) return [`SYNTAX: ${stmt}`];
    const inner = rest.slice(2, rest.length - 2);
    for (const part of inner.split(", ")) {
      const as = part.indexOf(" as ");
      let imported = as >= 0 ? part.slice(0, as) : part;
      const local = as >= 0 ? part.slice(as + 4) : part;
      if (imported.startsWith('"') || imported.startsWith("'")) imported = imported.slice(1, imported.length - 1);
      else if (imported === "default" && as < 0) return [`SYNTAX: ${stmt}`];
      out.push(`${local}<-${imported}@${src}`);
    }
    rest = "";
  }
  if (rest !== "") return [`SYNTAX: ${stmt}`];
  return out;
};

const sorted = (xs: string[]) => xs.slice().sort().join(" | ");

// Only imports that name `act` get a fix.
const hasAct = () => specs().some((s) => s === "act" || s === "actAs" || s === "actLit");

export const fixKeepsBindings = () => {
  if (!legalInput() || !hasAct()) return true;
  const fixed = runFix();
  if (fixed === "nofix") return false;
  const got = fixed.split("\n").flatMap(parseImport);
  return sorted(got) === sorted(specs().map(bindingOf));
};

// The rewrite keeps the file's quote style.
export const fixKeepsQuotes = () => {
  if (!legalInput() || !hasAct()) return true;
  const fixed = runFix();
  const other = quote === '"' ? "'" : '"';
  return !fixed.includes(other);
};
