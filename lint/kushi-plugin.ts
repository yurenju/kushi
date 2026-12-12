// Kushi's own lint rules, loaded by Oxlint as a JS plugin (see .oxlintrc.json).
// Every message says how to fix the problem and which doc explains the rule.
import path from "node:path";
import type { RuleTester } from "oxlint/plugins-dev";

type Rule = Parameters<RuleTester["run"]>[1];
type Visitor = ReturnType<Rule["create"] & {}>;
type ThrowStatement = Parameters<NonNullable<Visitor["ThrowStatement"]>>[0];
/** Any AST node, as Oxlint types the `parent` pointer. */
type AstNode = ThrowStatement["parent"];

const ERRORS_DOC = "docs/agents/errors.md";
const LAYERS_DOC = "docs/agents/coding-standards.md (模組分層)";

/** The name a function is known by: its own id, the variable, or the method it is assigned to. */
const functionName = (fn: AstNode): string | undefined => {
  if (
    fn.type !== "FunctionDeclaration" &&
    fn.type !== "FunctionExpression" &&
    fn.type !== "ArrowFunctionExpression"
  ) {
    return undefined;
  }
  if (fn.type !== "ArrowFunctionExpression" && fn.id != null) return fn.id.name;
  const parent = fn.parent;
  if (parent.type === "VariableDeclarator" && parent.id.type === "Identifier")
    return parent.id.name;
  if (
    (parent.type === "MethodDefinition" || parent.type === "Property") &&
    parent.key.type === "Identifier"
  ) {
    return parent.key.name;
  }
  return undefined;
};

/** Whether `node` sits inside a function whose name is in `allowed`. */
const isInsideFunctionNamed = (node: AstNode, allowed: ReadonlySet<string>): boolean => {
  for (let current: AstNode | null = node.parent; current != null; current = current.parent) {
    const name = functionName(current);
    if (name !== undefined && allowed.has(name)) return true;
  }
  return false;
};

/** Whether the file being linted is `src/lib/result/<file>`, home of the sanctioned exceptions. */
const isResultLibraryFile = (filename: string, file: string): boolean =>
  filename.split(path.sep).join("/").endsWith(`/src/lib/result/${file}`);

const THROW_ALLOWED_IN = new Set(["panic", "unreachable"]);

const noThrow: Rule = {
  meta: {
    type: "problem",
    docs: { description: "Only `panic()` and `unreachable()` may `throw`." },
    messages: {
      noThrow:
        "`throw` is only allowed inside `panic()` / `unreachable()`. " +
        "Expected error (the user or environment can cause it): return `err(new SomeError(...))` " +
        "and declare it in the `Result<T, E>` return type. " +
        "Bug or broken invariant: call `panic(message)` from src/lib/result. " +
        `See ${ERRORS_DOC}.`,
    },
  },
  create: (context) => ({
    ThrowStatement: (node) => {
      const allowed =
        isResultLibraryFile(context.filename, "defect.ts") &&
        isInsideFunctionNamed(node, THROW_ALLOWED_IN);
      if (!allowed) {
        context.report({ node, messageId: "noThrow" });
      }
    },
  }),
};

const TRY_ALLOWED_IN = new Set(["tryCatch", "fromPromise"]);

const noTryCatch: Rule = {
  meta: {
    type: "problem",
    docs: { description: "Only `tryCatch()` and `fromPromise()` may use `try/catch`." },
    messages: {
      noTryCatch:
        "`try/catch` is only allowed inside `tryCatch()` / `fromPromise()`. " +
        "Wrap the throwing call instead: `tryCatch(() => call(), (cause) => new SomeError(cause))`, " +
        "or `fromPromise(promise, (cause) => new SomeError(cause))` for async code, " +
        "then handle the returned Result. " +
        `See ${ERRORS_DOC}.`,
    },
  },
  create: (context) => ({
    TryStatement: (node) => {
      const allowed =
        isResultLibraryFile(context.filename, "boundary.ts") &&
        isInsideFunctionNamed(node, TRY_ALLOWED_IN);
      if (node.handler != null && !allowed) {
        context.report({ node, messageId: "noTryCatch" });
      }
    },
  }),
};

/** `src/` layers, top (may be imported by everyone) to bottom. */
const LAYERS = ["lib", "core", "editor/core", "editor/view", "adapters", "app"] as const;

/** The layer index of a path inside `src/`, or undefined if it is outside every layer. */
const layerOf = (srcRelative: string): number | undefined => {
  const posix = srcRelative.split(path.sep).join("/");
  if (posix.startsWith("../")) return undefined;
  // Entry files directly in src/ (main.tsx) belong to the app shell.
  if (!posix.includes("/")) return LAYERS.indexOf("app");
  const index = LAYERS.findIndex((layer) => posix.startsWith(`${layer}/`));
  return index === -1 ? undefined : index;
};

// oxlint passes native paths, but accept either separator so the rule (and its
// tests, which use POSIX paths) behave the same on Windows.
const findSrcRoot = (filename: string): string | undefined => {
  const at = filename.replaceAll("\\", "/").lastIndexOf("/src/");
  return at === -1 ? undefined : filename.slice(0, at + "/src".length);
};

const layerImports: Rule = {
  meta: {
    type: "problem",
    docs: { description: "Imports in `src/` only point down the layer order." },
    messages: {
      upward:
        "Layer `{{from}}` must not import from layer `{{to}}` ({{specifier}}). " +
        "Imports only point down: lib → core → editor/core → editor/view → adapters → app. " +
        "Move what both need into `{{from}}` or a layer above it, or pass it in as a parameter. " +
        `See ${LAYERS_DOC}.`,
    },
  },
  create: (context) => {
    const srcRoot = findSrcRoot(context.filename);
    const fromLayer =
      srcRoot === undefined ? undefined : layerOf(path.relative(srcRoot, context.filename));

    const check = (node: AstNode, source: unknown): void => {
      if (srcRoot === undefined || fromLayer === undefined) return;
      if (typeof source !== "string" || !source.startsWith(".")) return;
      const target = path.resolve(path.dirname(context.filename), source);
      const toLayer = layerOf(path.relative(srcRoot, target));
      if (toLayer === undefined || toLayer <= fromLayer) return;
      context.report({
        node,
        messageId: "upward",
        data: { from: LAYERS[fromLayer] ?? "", to: LAYERS[toLayer] ?? "", specifier: source },
      });
    };

    return {
      ImportDeclaration: (node) => check(node, node.source.value),
      ExportNamedDeclaration: (node) => check(node, node.source?.value),
      ExportAllDeclaration: (node) => check(node, node.source.value),
      ImportExpression: (node) =>
        check(node, node.source.type === "Literal" ? node.source.value : undefined),
    };
  },
};

const plugin: { meta: { name: string }; rules: Record<string, Parameters<RuleTester["run"]>[1]> } =
  {
    meta: { name: "kushi" },
    rules: {
      "no-throw": noThrow,
      "no-try-catch": noTryCatch,
      "layer-imports": layerImports,
    },
  };

export default plugin;
