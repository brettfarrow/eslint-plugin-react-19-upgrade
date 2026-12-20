// Shared logic for the no-default-props models (no-default-props*.tla.ts).
//
// Component:  const C = ({ <pattern> }) => ...;
// Then:       C.defaultProps = { <defaults> };
//
// The checks run the real rule's fixer (from dist/) against a mock ESLint
// context and compare the component's bindings before (React applies
// defaultProps) and after (the fixed destructuring pattern applies its own
// defaults). Each model file declares the state; this module holds no state.
import rule from "../../dist/rules/no-default-props.js";

// How the pattern destructures prop `a`.
//  short       { a }
//  renamedX    { a: x }
//  renamedB    { a: b }        (local name equals another prop's key)
//  ownDefault  { a = 9 }
export type PatA = "absent" | "short" | "renamedX" | "renamedB" | "ownDefault";
// How the pattern destructures prop `b`.
export type PatB = "absent" | "short" | "ownDefault";
// Prop `class` (a reserved word): only `{ class: cls }` is legal in a pattern.
export type PatC = "absent" | "renamed";

export type State = {
  pa: PatA;
  pb: PatB;
  pc: PatC;
  hasRest: boolean;
  dpA: boolean; // defaultProps has a: 1
  dpB: boolean; // defaultProps has b: 2
  dpC: boolean; // defaultProps has class: 3
  passA: boolean; // the caller passes a="P"
  passB: boolean;
  passC: boolean;
};

const ident = (name: string) => ({ type: "Identifier", name, text: name });
const lit = (v: string) => ({ type: "Literal", value: v, text: v });

const prop = (key: string, shape: string) => {
  if (shape === "short") {
    return { type: "Property", computed: false, kind: "init", shorthand: true, key: ident(key), value: ident(key), text: key };
  }
  if (shape === "renamedX" || shape === "renamedB" || shape === "renamed") {
    const local = shape === "renamedX" ? "x" : shape === "renamedB" ? "b" : "cls";
    return { type: "Property", computed: false, kind: "init", shorthand: false, key: ident(key), value: ident(local), text: `${key}: ${local}` };
  }
  // ownDefault: { key = 9 }
  const ap = { type: "AssignmentPattern", left: ident(key), right: lit("9"), text: `${key} = 9` };
  return { type: "Property", computed: false, kind: "init", shorthand: true, key: ident(key), value: ap, text: `${key} = 9` };
};

const buildPattern = (s: State) => {
  const properties: any[] = [];
  if (s.pa !== "absent") properties.push(prop("a", s.pa));
  if (s.pb !== "absent") properties.push(prop("b", s.pb));
  if (s.pc !== "absent") properties.push(prop("class", s.pc));
  if (s.hasRest) properties.push({ type: "RestElement", text: "...rest" });
  return { type: "ObjectPattern", properties, text: "PATTERN" };
};

const buildDefaults = (s: State) => {
  const properties: any[] = [];
  if (s.dpA) properties.push({ type: "Property", computed: false, kind: "init", key: ident("a"), value: lit("1"), text: "a: 1" });
  if (s.dpB) properties.push({ type: "Property", computed: false, kind: "init", key: ident("b"), value: lit("2"), text: "b: 2" });
  if (s.dpC) properties.push({ type: "Property", computed: false, kind: "init", key: ident("class"), value: lit("3"), text: "class: 3" });
  return { type: "ObjectExpression", properties };
};

// Runs the real rule and returns the new parameter text, or "" if it reports
// with no fix, or "noreport".
const runFix = (s: State) => {
  const pattern = buildPattern(s);
  const fn = { type: "ArrowFunctionExpression", params: [pattern] };
  const declarator = { type: "VariableDeclarator", init: fn };
  const variable = { defs: [{ node: declarator }] };
  const scope = { set: { get: (name: string) => (name === "C" ? variable : undefined) }, upper: null };
  let result = "noreport";
  const sourceCode = {
    getText: (n: any) => n.text,
    getScope: () => scope,
  };
  const context = {
    sourceCode,
    report: (d: any) => {
      result = "";
      if (!d.fix) return;
      const fixer = {
        replaceText: (n: any, text: string) => ({ n, text }),
        remove: (n: any) => ({ n, text: "" }),
      };
      const fixes = d.fix(fixer);
      if (!fixes) return;
      for (const f of fixes) if (f.n === pattern) result = f.text;
    },
  };
  const visitors = rule.create(context);
  const node = {
    type: "AssignmentExpression",
    left: { type: "MemberExpression", object: ident("C"), property: ident("defaultProps") },
    right: buildDefaults(s),
    parent: { type: "ExpressionStatement" },
  };
  visitors.AssignmentExpression(node);
  return result;
};

// ---- Semantics -----------------------------------------------------------

const KEYS = ["a", "b", "class"];
const passed = (s: State, k: string) => (k === "a" ? s.passA : k === "b" ? s.passB : s.passC);
const dp = (s: State, k: string) => (k === "a" ? s.dpA : k === "b" ? s.dpB : s.dpC);
const dpValue = (k: string) => (k === "a" ? "1" : k === "b" ? "2" : "3");

// One destructuring entry: key, local binding, default text ("" = none).
type Part = { rest: boolean; key: string; local: string; def: string };

const originalParts = (s: State): Part[] => {
  const parts: Part[] = [];
  const add = (key: string, shape: string) => {
    if (shape === "absent") return;
    if (shape === "short") parts.push({ rest: false, key, local: key, def: "" });
    else if (shape === "renamedX") parts.push({ rest: false, key, local: "x", def: "" });
    else if (shape === "renamedB") parts.push({ rest: false, key, local: "b", def: "" });
    else if (shape === "renamed") parts.push({ rest: false, key, local: "cls", def: "" });
    else parts.push({ rest: false, key, local: key, def: "9" });
  };
  add("a", s.pa);
  add("b", s.pb);
  add("class", s.pc);
  if (s.hasRest) parts.push({ rest: true, key: "", local: "rest", def: "" });
  return parts;
};

// Parses the fixer's output: "{ p1, p2, ... }" where each p is
// "k", "k = v", "k: l", "k: l = v" or "...rest".
const parseParts = (text: string): Part[] => {
  const inner = text.slice(2, text.length - 2);
  if (inner === "") return [];
  return inner.split(", ").map((p: string) => {
    if (p.startsWith("...")) return { rest: true, key: "", local: p.slice(3), def: "" };
    const eq = p.indexOf(" = ");
    const lhs = eq >= 0 ? p.slice(0, eq) : p;
    const def = eq >= 0 ? p.slice(eq + 3) : "";
    const colon = lhs.indexOf(": ");
    const key = colon >= 0 ? lhs.slice(0, colon) : lhs;
    const local = colon >= 0 ? lhs.slice(colon + 2) : lhs;
    return { rest: false, key, local, def };
  });
};

// The prop value seen for key k ("" means undefined).
type Obj = { a: string; b: string; class: string };

const destructure = (parts: Part[], obj: Obj) => {
  const out: string[] = [];
  const listed: string[] = [];
  for (const p of parts) {
    if (p.rest) continue;
    listed.push(p.key);
    const v = (obj as any)[p.key];
    out.push(`${p.local}=${v === "" ? p.def || "undefined" : v}`);
  }
  for (const p of parts) {
    if (!p.rest) continue;
    const restKeys = KEYS.filter((k) => !listed.includes(k) && (obj as any)[k] !== "");
    out.push(`${p.local}={${restKeys.map((k) => `${k}:${(obj as any)[k]}`).join(",")}}`);
  }
  return out.join(" ");
};

const value = (s: State, k: string, withDefaults: boolean) =>
  passed(s, k) ? "P" : withDefaults && dp(s, k) ? dpValue(k) : "";

// What React 18 gives the component: passed props, with defaultProps filling
// in the missing keys.
const before = (s: State) =>
  destructure(originalParts(s), {
    a: value(s, "a", true),
    b: value(s, "b", true),
    class: value(s, "class", true),
  });

// What the fixed component sees once defaultProps is deleted.
// Only bindings the original pattern declared are compared: the fixer also adds
// missing defaultProps keys as new bindings, which tests/tests.mts expects.
const after = (s: State, fixed: string) => {
  const declared = originalParts(s).map((p) => p.local);
  return destructure(parseParts(fixed).filter((p) => declared.includes(p.local)), {
    a: value(s, "a", false),
    b: value(s, "b", false),
    class: value(s, "class", false),
  });
};

// Inputs worth checking: defaultProps is not empty, and the original pattern is
// itself legal (`{ a: b, b }` declares b twice, so it is excluded).
const anyDefaults = (s: State) =>
  (s.dpA || s.dpB || s.dpC) && !(s.pa === "renamedB" && s.pb !== "absent");

// ---- Properties ------------------------------------------------------------

// The fix keeps every binding the component sees, for every caller.
export const fixPreservesProps = (s: State) => {
  if (!anyDefaults(s)) return true;
  const fixed = runFix(s);
  if (fixed === "" || fixed === "noreport") return true;
  return before(s) === after(s, fixed);
};

const RESERVED = ["class", "default", "for", "new", "delete", "in", "if", "do"];

// The fixed pattern declares each binding once and binds no reserved word.
export const fixIsValidSyntax = (s: State) => {
  if (!anyDefaults(s)) return true;
  const fixed = runFix(s);
  if (fixed === "" || fixed === "noreport") return true;
  const locals = parseParts(fixed).map((p) => p.local);
  const unique = locals.every((l, i) => locals.indexOf(l) === i);
  return unique && locals.every((l) => !RESERVED.includes(l));
};
