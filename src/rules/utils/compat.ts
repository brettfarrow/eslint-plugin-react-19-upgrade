// src/rules/utils/compat.ts
//
// Rule types and accessors that work across the supported ESLint versions
// (peer dependency: eslint >= 7). Older versions expose the source code,
// filename and scope helpers as context methods instead of properties.

import type { Rule, Scope, SourceCode } from "eslint";
import type * as ESTree from "estree";
import type {} from "estree-jsx";

export interface PluginRuleMeta extends Rule.RuleMetaData {
  ruleId: string;
}

export interface PluginRule extends Rule.RuleModule {
  meta: PluginRuleMeta;
}

interface LegacyRuleContext {
  getSourceCode?(): SourceCode;
  getFilename?(): string;
  getDeclaredVariables?(node: ESTree.Node): Scope.Variable[];
  getScope?(): Scope.Scope;
}

type AnyContext = Rule.RuleContext & LegacyRuleContext;

export function getSourceCode(context: Rule.RuleContext): SourceCode {
  const ctx: AnyContext = context;
  return ctx.sourceCode ?? ctx.getSourceCode!();
}

export function getFilename(context: Rule.RuleContext): string {
  const ctx: AnyContext = context;
  return ctx.filename ?? ctx.getFilename!();
}

// SourceCode#getDeclaredVariables and SourceCode#getScope arrived in
// ESLint 8.38 and 8.37.
export function getDeclaredVariables(
  context: Rule.RuleContext,
  node: ESTree.Node,
): Scope.Variable[] {
  const ctx: AnyContext = context;
  const sourceCode = getSourceCode(context);
  return typeof sourceCode.getDeclaredVariables === "function"
    ? sourceCode.getDeclaredVariables(node)
    : ctx.getDeclaredVariables!(node);
}

export function getScope(
  context: Rule.RuleContext,
  node: ESTree.Node,
): Scope.Scope {
  const ctx: AnyContext = context;
  const sourceCode = getSourceCode(context);
  return typeof sourceCode.getScope === "function"
    ? sourceCode.getScope(node)
    : ctx.getScope!();
}

// ESLint sets `parent` on every node it visits; the ESTree types omit it.
export function parentOf(node: ESTree.Node): Rule.Node | null {
  return (node as ESTree.Node & { parent?: Rule.Node | null }).parent ?? null;
}

// The quote character a string literal was written with.
export function quoteOf(node: ESTree.Literal | null | undefined): "'" | '"' {
  const first = node?.raw?.[0];
  return first === "'" ? "'" : '"';
}
