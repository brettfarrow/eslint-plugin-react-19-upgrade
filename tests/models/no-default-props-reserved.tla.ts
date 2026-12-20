// Model of the no-default-props autofix with a reserved-word key, `class`,
// in defaultProps. 16 initial states.
//
// Each combination of the values below is an initial state; see
// no-default-props.shared.ts for what is built and checked. TLA-ts stalls on
// models with much over a few hundred initial states, so the input space is
// split across no-default-props*.tla.ts files.
import * as shared from "./no-default-props.shared.ts";

let pa: "absent" | "short";
let pb: "absent";
let pc: shared.PatC;
let hasRest: false;
let dpA: boolean;
let dpB: false;
let dpC: boolean;
let passA: false;
let passB: false;
let passC: false;

const state = (): shared.State => ({ pa, pb, pc, hasRest, dpA, dpB, dpC, passA, passB, passC });

// The fix keeps every binding the component sees, for every caller.
export const fixPreservesProps = () => shared.fixPreservesProps(state());

// The fixed pattern declares each binding once and binds no reserved word.
export const fixIsValidSyntax = () => shared.fixIsValidSyntax(state());
