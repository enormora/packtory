# How it works under the hood

This document explains the pipeline, the data structures, and the algorithms that drive bundling, dead-code elimination, import rewriting, automatic versioning, on-disk artifact emission, and parallel scheduling. It is written for engineers who want to contribute, debug, or simply understand the trade-offs , not for end users (read the [readme](../readme.md) for that).

## 1. The pipeline

A single `packtory publish` run is a chain of seven stages. Each stage produces an immutable artifact consumed by the next. `packtory pack` (§10) reuses every stage up through the version manager and swaps the bundle emitter for a disk-writing variant.

```mermaid
flowchart LR
    A([Config]) --> B[Validation +<br/>Package Graph]
    B --> C(Resource Resolver)
    C --> D(Linker)
    D ==> E[[Dead-Code Eliminator]]
    E --> F[[Checks]]
    F ==> G(Version Manager)
    G --> H([Bundle Emitter])

    subgraph PP1 ["per package"]
        C
        D
    end
    subgraph CP ["cross-package"]
        E
        F
    end
    subgraph PP2 ["per package"]
        G
        H
    end

    classDef input fill:#0ea5e9,stroke:#0369a1,stroke-width:2px,color:#fff,font-weight:bold
    classDef perPkg fill:#6366f1,stroke:#4338ca,stroke-width:2px,color:#fff,font-weight:bold
    classDef crossPkg fill:#ec4899,stroke:#be185d,stroke-width:2px,color:#fff,font-weight:bold
    classDef output fill:#10b981,stroke:#047857,stroke-width:2px,color:#fff,font-weight:bold

    class A,B input
    class C,D perPkg
    class E,F crossPkg
    class G,H output

    linkStyle 0,1,2 stroke:#6366f1,stroke-width:2px
    linkStyle 3 stroke:#ec4899,stroke-width:3px
    linkStyle 4 stroke:#ec4899,stroke-width:2px
    linkStyle 5 stroke:#10b981,stroke-width:3px
    linkStyle 6 stroke:#10b981,stroke-width:2px

    style PP1 fill:#eef2ff,stroke:#6366f1,stroke-width:1px,stroke-dasharray:4 3,color:#4338ca
    style CP fill:#fdf2f8,stroke:#ec4899,stroke-width:1px,stroke-dasharray:4 3,color:#be185d
    style PP2 fill:#ecfdf5,stroke:#10b981,stroke-width:1px,stroke-dasharray:4 3,color:#047857
```

The artifact names are not arbitrary; they form a type ladder:

| Stage                | Input                         | Output                        |
| -------------------- | ----------------------------- | ----------------------------- |
| Resource Resolver    | `ResourceResolveOptions`      | `ResolvedBundle`              |
| Linker               | `ResolvedBundle`              | `LinkedBundle`                |
| Dead-Code Eliminator | `LinkedBundle[]`              | `AnalyzedBundle[]`            |
| Checks               | `AnalyzedBundle[]`            | issues (string[])             |
| Version Manager      | `AnalyzedBundle`              | `VersionedBundleWithManifest` |
| Bundle Emitter       | `VersionedBundleWithManifest` | published tarball             |

Two stages , dead-code elimination and checks , operate on the full set of bundles together. Everything else runs per-package and is parallelised by the **scheduler** (§3).

## 2. The package graph

The user describes packages as a flat list with optional `bundleDependencies` / `bundlePeerDependencies`. Validation turns that list into a directed graph `G = (V, E)` where:

- $V$ = package names
- $(a, b) \in E$ iff package $a$ declares package $b$ as a bundle (peer-)dependency

Cycles are rejected at validation time. The graph is stored on the validated config and reused by both the scheduler and the linker.

## 3. The scheduler

The scheduler decides which packages can run in parallel without violating dependency order.

### Topological generations

For each generation we collect every package with in-degree 0, then "delete" them (decrement in-degree of their successors), and repeat until the graph is empty. The result is a partition of $V$:

$$
\text{generations}(G) = (V_0, V_1, \ldots, V_k) \quad \text{where} \quad V_i = \{ v \in V \setminus \bigcup_{j < i} V_j \mid \mathrm{indeg}(v, G_i) = 0 \}
$$

Packages in the same generation have no path between them and can be executed concurrently with `Promise.allSettled`. The implementation is `getTopologicalGenerations`.

### Why we reverse the graph first

The graph stored in the config has edges _from consumer to dependency_ (`A → B` means "A bundles B"). But the scheduler must run **dependencies before consumers**: it needs every `VersionedBundle` of `B` ready before `A` can rewrite its imports.

So before partitioning into generations, the scheduler calls `packageGraph.reverse()`. After reversal `B → A`, sources have in-degree 0, and they fall into generation 0.

```mermaid
flowchart LR
    subgraph CFG ["config graph (consumer → dep)"]
        A1((A)) -.-> B1((B))
        A1 -.-> C1((C))
    end
    subgraph REV ["reversed (run order)"]
        B2((B)) ==> A2((A))
        C2((C)) ==> A2
    end

    classDef consumer fill:#f59e0b,stroke:#b45309,stroke-width:2px,color:#fff,font-weight:bold,font-size:18px
    classDef dependency fill:#06b6d4,stroke:#0e7490,stroke-width:2px,color:#fff,font-weight:bold,font-size:18px

    class A1,A2 consumer
    class B1,B2,C1,C2 dependency

    linkStyle 0,1 stroke:#94a3b8,stroke-width:2px,stroke-dasharray:6 4
    linkStyle 2,3 stroke:#0e7490,stroke-width:3px

    style CFG fill:#fef3c7,stroke:#f59e0b,stroke-width:1px,stroke-dasharray:4 3,color:#92400e
    style REV fill:#cffafe,stroke:#06b6d4,stroke-width:1px,color:#0e7490
```

### Cross-generation state

After every generation the scheduler appends the produced `LinkedBundle`s (or `VersionedBundle`s, depending on the phase) into a flat list and passes it to the next generation's `createOptions`. That list is what the linker uses to do import substitution (§5).

## 4. Stage: Resource Resolver, dependency scanning

Goal: starting from a package's root files, find **every local source file reachable through `import` statements**, plus every `node_modules` import that needs to land in the generated `package.json`.

Runtime discovery includes `.js`, `.mjs`, and `.cjs` files. Literal `require(...)`
references in `.cjs` files follow the same dependency graph as ESM imports.
Unresolved static references fail during scanning. During manifest generation,
every retained external dependency must have a version in the effective
`mainPackageManifest.dependencies` or `peerDependencies`; `devDependencies` alone
does not suffice. This checks emitted package dependencies, not unused source or
arbitrary computed imports. Dependency inspection can report `missing-version`
without generating a manifest.

### Algorithm

```text
scan(root, sourcesFolder):
    project ← create ts-morph Project rooted at sourcesFolder
    graph ← empty directed acyclic graph
    visitBreadthFirst(root):
        for each import literal L in current file:
            target ← ts.resolveModuleName(L, …)        # uses the host's tsconfig
            if target is inside /node_modules/:
                record external dependency
            else:
                add edge current → target, recurse
```

A few details worth highlighting:

- **Module resolution is delegated to TypeScript** (`ts.resolveModuleName`). This means packtory respects `tsconfig.json` `paths`, conditional exports, ESM resolution rules, and `.js`-extension imports of `.ts` files , for free.
- **Node built-ins** (`node:fs`, etc.) are silently ignored. Anything else that fails to resolve throws.
- The external-dependency extractor uses a small regex to pull the package name out of a `node_modules/…` path, with care for scoped packages (`@scope/name`).
- The graph is flattened with a breadth-first walk into the `DependencyFiles` shape that downstream stages consume.
- The root `package.json` target is reserved for Packtory's generated manifest. Imports that resolve to the package root manifest are marked as generated-manifest resources and synthesized later; any non-generated local file that would target root `package.json` fails before artifact assembly.

### Literal sources

"Import literal" above covers two syntactic shapes, both reduced to the same resolution pipeline:

1. The static specifiers ts-morph already exposes through `getImportStringLiterals`: `import` / `export … from`, dynamic `import(...)`, `import = require(...)`, and type-position `import(...)`.
2. `import.meta.resolve('<static-string>')` call sites, recognized by matching the `CallExpression → PropertyAccessExpression → MetaProperty(import)` shape and accepting the call only when its single argument is a `StringLiteral`. Any other argument shape (variable, template literal, missing or extra arguments) throws , packtory deliberately does not implement its own resolver, so non-static specifiers cannot be resolved deterministically.

For `import.meta.resolve` the classifier reuses the same `external-package` / `local-asset` / `local-code` outcomes as a regular import: a resolved target inside `node_modules` adds the owning package as a dependency without tracking the individual file, `.json` / `.wasm` targets become leaf asset references, and a code target is recursed into like any other reachable source file.

### Source maps and declarations

If `includeSourceMapFiles: true`, the scanner also locates the paired `.map` for every code file (`source-map-file-locator.ts`) and adds it to the graph as a leaf. If a root declares a `.d.ts`, a declaration scan is performed with `resolveDeclarationFiles: true` so the rooted type graph is captured alongside the JavaScript graph. Declaration companions for arbitrary JavaScript dependencies are not scanned at this stage.

### Bridging TypeScript's exports strictness for JS-only dependencies

Node.js's `exports` field is a runtime resolution map: only the `import`, `require`, and `default` conditions are part of the spec. The `types` condition is a TypeScript convention layered on top. Under `moduleResolution: node16`, TypeScript refuses to follow an `exports` entry that has no `types` condition (or sibling `.d.ts`), even when the target is a perfectly resolvable JavaScript file , so a spec-compliant JS-only dependency like `{ "exports": { ".": { "import": "./lib/index.js" } } }` becomes unresolvable to the scanner.

Packtory bridges the gap with a virtual file-system layer wrapping the ts-morph host. When a `node_modules/<package>/package.json` is read, the layer walks the `exports` tree and, for every conditions object that has an `import` (or `default`) target but no `types` sibling, synthesizes a `types` condition pointing at the same JavaScript file. TypeScript then follows the synthetic condition, lands on the `.js`, and , because `allowJs` is enabled for the analysis project , loads it as a source file. Manifests with an explicit `types` condition, manifests without `exports`, and reads outside `node_modules` are left untouched. The patch lives at the analysis layer only; the user's own build configuration and the dependency's published manifest are never modified.

## 5. Stage: Linker , import path rewriting

This is where packtory turns "monorepo with relative imports" into "npm package that references its siblings by name".

### What gets rewritten

Given the current bundle's resource graph and the already-built `LinkedBundle`s of its sibling packages, the linker looks at every direct dependency edge and asks:

> _Is the file on the other end owned by some sibling bundle?_

If yes, the import is replaced. The path becomes `<siblingName>/<targetFilePath>`. The matched source file is removed from the current bundle's graph (it'll be shipped by the sibling), and the sibling name is recorded as a `bundleDependency`.

When a rewritten cross-package import targets a sibling JavaScript file, packtory records that exact sibling source path. After the first link pass, typed sibling packages promote only the readable declaration companions for those substituted JavaScript files, then the final link and analysis run from that narrowed file set. This keeps implicit substitution exports typed when the companion exists without bundling unrelated declaration files.

Each link pass indexes sibling source paths and public exports once. Requests still
check their required symbols independently, including aliases and namespace imports.
Requests for public roots use their declared specifiers directly.

```mermaid
flowchart LR
    subgraph BEFORE ["before"]
        A[/command-line-interface.ts/] -. "./lib/index.js" .-> B[/lib/index.ts/]
    end
    subgraph AFTER ["after substitution"]
        A2[/command-line-interface.ts/] == "image-resizer-lib/index.js" ==> S[(image-resizer-lib)]
    end

    classDef file fill:#3b82f6,stroke:#1d4ed8,stroke-width:2px,color:#fff,font-weight:bold
    classDef package fill:#8b5cf6,stroke:#6d28d9,stroke-width:2px,color:#fff,font-weight:bold

    class A,B,A2 file
    class S package

    linkStyle 0 stroke:#94a3b8,stroke-width:2px,color:#475569,font-style:italic
    linkStyle 1 stroke:#6d28d9,stroke-width:3px,color:#5b21b6,font-weight:bold

    style BEFORE fill:#dbeafe,stroke:#3b82f6,stroke-width:1px,stroke-dasharray:4 3,color:#1e40af
    style AFTER fill:#ede9fe,stroke:#8b5cf6,stroke-width:1px,color:#5b21b6
```

### How the rewrite actually happens

We do _not_ do regex on the source. The linker obtains import literal ranges from the existing ts-morph AST, resolves each specifier with `ts.resolveModuleName`, and applies matched replacements through the shared source-transformation module. This preserves whitespace, quote style, and trailing commas exactly. A small caveat applies to `.d.ts` imports , the basename of the original specifier is preserved in case the consumer relies on it.

### Why the order matters

The scheduler runs dependencies _before_ consumers (§3) precisely so that when the linker reaches package `A`, every sibling it might reference is already a fully-built `LinkedBundle` with stable `targetFilePath`s. There is no two-pass resolution.

## 6. Stage: Dead-Code Eliminator (tree-shaking, in plain language)

This is the most subtle stage. The goal is to drop every top-level declaration that nothing reaches, so the published package ships only what consumers actually use.

### The intuition first

A modern JavaScript bundle is a graph where:

- **Nodes** are _top-level bindings_: a function, class, type, enum, variable, or named import declared at the top of a file.
- **Edges** go from a binding to every other binding it references in its own body.
- **Roots** are the bindings that are _exported from public root files_ , these are the things consumers can actually import.

If you start at the roots and walk all edges, every binding you visit is _reachable_. Everything else is dead, and packtory deletes it.

This is the same idea every bundler uses; the part that differs is **how you decide what is a root** and **how strict you are about side effects**.

### Step 1 , Extract bindings

For every code file in the bundle, packtory walks the top-level statements and records one `BindingDescriptor` per declared name. Combined declarations like `const a = 1, b = 2;` produce two descriptors so they can be removed independently.

Each binding gets an id: `bindingIdentifier = "<filePath>::<name>"`.

### Step 2 , Find the roots (seeds)

Three kinds of seeds are added to a set $S$:

1. Every exported binding in any public root file. These are what consumers can `import`.
2. Every binding referenced by an **impure top-level statement** (anywhere in the bundle). Impure top-level code runs unconditionally on import, so anything it touches is live by definition. The classifier is described in §6.5.
3. **Cross-bundle seeds** , bindings that another packtory-managed bundle actually consumes. Without this, exports that exist _only_ for sibling packages would look dead and be deleted. See §6.4.

Star reexports resolve export origins through transitive barrels and cycles. Known export surfaces become explicit lists of unique names, allowing unused conflicting declarations to disappear without exposing an ambiguous name. Named requests that would fail module linking retain that failure. Bare stars exclude defaults; namespace reexports include them.

### Step 3 , Breadth-first closure

Reachability is then a plain breadth-first closure over the binding graph:

$$
R = \mathrm{closure}(S, \mathrm{neighbors}) \quad \text{where} \quad \mathrm{neighbors}(b) = \{ b' \mid b' \text{ is referenced inside the body of } b \}
$$

The neighbour relation is computed by walking every `Identifier` inside the binding's declaration node and resolving its `Symbol` via the TypeScript compiler. Three consequences:

- **Shadowing works correctly**: an inner `const foo = 1` shadows an outer `foo`, and the compiler tells us so. Naïve text matching would get this wrong.
- **Import aliases follow through**: `import { x as y }` is tracked back to the original export.
- **Dynamic imports preserve observed exports**: known property reads can prune other exports; namespace escape or enumeration retains all exports. Unreachable calls do not retain exports. Module evaluation remains lazy.
- **Namespace observations preserve exports**: using a namespace as a value, including enumeration or passing it to another function, retains its exports. Direct property reads such as `namespace.value` retain only the referenced exports.

Implementation: `breadthFirstClosure`.

### Step 4, remove what survives

For every file, the analyzer computes:

```text
shouldTransform  = transformationsEnabled
survivingNames   = shouldTransform ? reachable ∩ fileBindings : fileBindings
```

Impure top-level statements seed reachability along with the bindings they reference. Unrelated dead declarations can still be removed, including declarations on the same source line. Line numbers identify effects in diagnostics, not reachability.

Local expressions can also be simplified by bounded evaluation before building the reachability graph. The evaluator follows primitive values and fresh records through synchronous functions, known branches, local assignments, finite `for`, `while`, and `do...while` loops, and nested calls. Loops support unlabelled `break` and `continue` within the same evaluation budget. Repeated calls with the same primitive arguments can share proven primitive results within an evaluated expression. Arguments still evaluate in order; record arguments and results preserve their mutations and identity. Proven primitive results replace calls, property reads, binary operations, unary operations, and `typeof`, allowing unused implementations to disappear even when their results remain public. Unknown values, observable operations, exceptions, direct eval, and exhausted evaluation budgets preserve the computation. Evaluation interprets supported syntax without running application code or accessing the environment.

Runtime and bundle preparation each stop after 32 distinct source states, retaining
any remaining computation. Nested constant branches are reduced together while
preserving retained source locations, so their nesting depth does not consume
additional preparation passes.

Synchronous `using` declarations can disappear when their resources are proven nullish. Other resource declarations retain initialization and disposal, including the suspension of `await using`.

Primitive unary plus and minus follow JavaScript numeric conversion for known strings, booleans, null, and undefined. Unary plus on BigInt retains its native TypeError.

Known `switch` discriminants select cases with strict equality, including BigInt literals and record identity. Evaluation preserves case-expression order, default selection, fallthrough, lexical scope, and abrupt completions within the same budget. BigInt results retain their exact literal values.

After runtime dependencies resolve, proven primitive `const` exports and fixed default snapshots can specialize imported reads and feed the same evaluator. Local values propagate through reexports, namespace snapshots, and chains of derived constants. This can remove local loops or recursion whose inputs come from dependencies. Module evaluation remains. Acyclic synchronous modules can supply constants even when initialization logs or throws; their effects and exceptions stay in the emitted dependency. Stable imported functions called with proven primitive arguments can also reduce to their results, including reads of initialized module constants. Write targets, delete operands, and unproved callees keep their original references.

Record evaluation tracks own data fields, nested allocations, computed primitive keys, and allocation identity. Updates through aliases, arithmetic and logical assignments, and loops over local record state can collapse to primitive results. Assignment targets are evaluated once before the right-hand side. A factory result such as `make(21).answer` can become `42` without emitting the intermediate record. Missing properties remain unknown unless the record has a null prototype. Completed calls with unused record results can disappear, including cyclic records, without serializing those results. Creating methods, accessors, and function-valued fields is harmless when their keys are proven safe; reading or writing those fields remains unknown. Unknown inherited writes, descriptor changes, and coercion of records prevent a proof. Escaped object constants do not supply record facts.

Private arrays supply their own length and data entries to evaluation, including sparse lengths and updates to existing entries through aliases. Hole reads, inherited properties, length writes, spreads, and custom iteration remain conservative. Object destructuring can read proven own fields, nested records, computed primitive keys, and defaults without emitting the producing computation.

Proven local identity calls can return their sole argument directly even when its value is unknown. Substitution preserves argument effects, exceptions, receiver behavior, and anonymous function or class names. Additional arguments, rest parameters, and hoisted parameter replacements prevent this substitution.

Known conditions also remove unreachable branches and short-circuit operands, including inside public functions. Dominating primitive constants supply facts to evaluation, including aliases and nullish optional-chain receivers. Calls during module evaluation can also read captured primitive constants already initialized before the evaluated expression. Function-local captures and early initialization callbacks retain their initialization checks. Parentheses still delimit optional chains. Cleanup preserves hoisted declarations, directive boundaries, and call receiver behavior.

Function and method bodies with a proven parameter-independent primitive result can reduce to that result, including fixed loops and switches. Signatures, parameter default effects, directives, and async/generator behavior remain. Executed `await` and `yield` expressions prevent body folding. Selected switch effects survive pruning; scope-sensitive switches retain their declarations and break targets. Unreachable initializers can disappear while required variable hoisting and lexical temporal dead zones remain.

Unused local result bindings can disappear while their initializers still execute. Pure primitive and literal creation initializers disappear too. Cleanup preserves inferred class names, lexical initialization errors, shared parameter bindings, and declarations visible to direct eval. Symbol inspection retains original locations and records removed bindings even when initializer effects remain.

Unused calls to proven pure local functions can disappear even with unknown arguments. A supported body returns a parameter, a pure literal or structure, or nothing. Argument evaluation remains in order, including effects and exceptions. Reassigned functions, dynamic scopes, parameter defaults, destructuring parameters, and spread arguments prevent this reduction.

Unused construction of stable local base classes can disappear when no constructor or instance field needs to run. Argument effects and exceptions remain in order. Class definition effects stay separate: computed keys run before static initializers, and key conversion effects or errors remain observable. Fresh instances support `typeof`, truthiness, and identity evaluation; prototype-dependent reads remain unknown.

Unused object bindings can disappear when property reads and defaults are proven safe for a fresh object literal or a constant with a single use. Known own values can bypass effectful defaults; pure getter reads and setter-only reads can also disappear. Effectful object creation remains in order. Unproved inherited reads, getters, computed keys, and rest patterns preserve the computation.

Namespace demand follows constant aliases, default exports, and named or namespace reexports. Known property reads can prune unobserved exports, including through awaited dynamic imports. Constant object destructuring of an awaited dynamic import also limits demand to its named properties, including renamed bindings and defaults. Rest bindings and computed destructuring keys preserve all exports. Computed import paths use bounded primitive proofs when their artifact target is known; unresolved computed imports retain possible local module exports. Observations in unreachable bindings do not retain exports; demand is recomputed when another bundle consumes an export. Module evaluation stays lazy. Namespace escape, enumeration, and unknown keys preserve all exports. A `then` export is analyzed separately because it can resolve a different value or observe its namespace receiver. Stable member calls retain the receiver properties they read, including through sibling and recursive method calls. Escaping receivers and unknown call targets stay conservative. Namespace analysis budgets scale with syntax size, up to 32,768 evaluations. Exhausted budgets retain all namespace properties.

Preparation tracks retained source ranges for diagnostics, trace events, and source maps, including repeated source text.

Purity facts distinguish known primitives from values that are merely safe to evaluate. Arithmetic and interpolation must also preserve conversion effects and exceptions. Array and call spreads preserve iterator execution and possible exceptions.

Public type references retain available declaration signatures without retaining their unused runtime counterparts. Private declaration exports can disappear independently of other public value exports.

The declaration remover tracks surviving bindings and export names independently, so an unused export alias can disappear while its locally used value remains. Combined declarations are split so each declarator can be removed independently. The same pass repairs stale import declarations: dead default, namespace, named, and aliased import bindings are removed; runtime imports with no surviving specifiers become bare imports; type-only imports with no surviving specifiers are removed. Empty reexports preserve module evaluation. Bare imports and forwarding links to proven empty ESM modules can disappear, allowing unused empty files to be pruned. Requests with import attributes remain. If removing the last import or export would turn a module into a script, `export {};` is inserted.

### 6.4 Cross-bundle seeding

This is the algorithm that prevents packtory from accidentally deleting exports that _only_ siblings depend on.

For every package `P` being built, and every code file `F` in `P`, we look at `F`'s `import`/`export … from` statements. If the module specifier looks like `<siblingName>/<targetPath>` (i.e. the linker has already rewritten it in §5), we resolve the target file inside the sibling bundle and seed:

| Statement form                              | Seeded binding(s) in sibling |
| ------------------------------------------- | ---------------------------- |
| `import x from 'package/f.js'`              | `default`                    |
| `import { a, b as c } from 'package/f.js'`  | `a` and `b`                  |
| `import * as namespace from 'package/f.js'` | _every_ binding in `f.js`    |
| `export { a } from 'package/f.js'`          | `a`                          |
| `export * from 'package/f.js'`              | _every_ binding in `f.js`    |

**Gating on local reachability.** A cross-bundle import only seeds the sibling if the _local_ binding it produces is itself reachable in the consuming bundle. If `cli.ts` does `import foo from 'lib/foo.js'` but never uses `foo`, that import is local-dead and is not propagated to `lib`. This commit message is worth checking: `ae179d5 Gate cross-bundle seeds on consumer-side reachability`.

The whole exchange happens in two phases:

1. Per-bundle: compute `localReachable` (Step 3 above, ignoring cross-bundle seeds).
2. Cross-bundle: walk every bundle's imports, produce a `Map<bundleName, Set<bindingIdentifier>>` of external seeds, then recompute reachability for each bundle by adding those seeds.

### 6.5 The side-effect classifier

DCE analyzes prepared package contents in memory. Virtual file paths follow the
published layout so local imports resolve against the prepared files. External
dependency purity analysis uses each importing file's original on-disk location
and recorded source specifier, preserving lookup of nearby `node_modules`.
Dependency re-exports resolve from the dependency's own location. Linked sibling
packages use cross-bundle analysis rather than installed copies. Purity summaries
remain cached in memory within each TypeScript project.

Dependency summaries distinguish returned values from function properties and preserve literal property names. Effectful parameter initialization or return-value construction prevents an automatic purity proof. Reassignment, object mutation, unknown escapes through aliases, and direct eval invalidate inferred facts. Getters on returned objects remain observable when those objects are read or spread.

Callable proofs follow runtime ESM implementations rather than type declarations. Async and generator results keep their Promise and iterator semantics, including when the callable has a purity annotation.

The classifier identifies statements that may run observable code during module evaluation. It treats the following as effectful unless a narrower proof succeeds:

- An expression statement: `console.log(...)`, `Object.freeze(...)`, IIFEs.
- A top-level `await`.
- A class declaration or expression with decorators, static blocks, impure static initializers, or heritage that cannot be proven safe. Safe heritage is `null`, an inline ordinary function, or a recursively pure inline class. Other heritage is retained because constructor validation and superclass prototype access can throw or run code.
- A control-flow statement (`if`, `for`, `while`, `try`, `switch`, …).
- A variable declarator whose initializer cannot be proven free of effects and exceptions. Local evaluation and dependency summaries can prove calls safe.
- An object or array binding pattern that survives preparation. Destructuring can invoke getters, defaults, computed keys, or iterators, and can throw even when no names are bound. Unproved reads retain these declarations and their dependencies. Creating an unused object with getters remains removable when its creation is pure.
- A bare import of a `.css` file (e.g. `import './styles.css';`). CSS is the one asset format on a standards track (Import Attributes / CSS module type), so it gets explicit handling; other formats like `.scss`, `.less`, or images are bundler-only conventions and packtory makes no attempt to recognise them.
- Any statement kind the classifier doesn't recognise (fail-closed).

Literal and function creation can be pure. Identifier reads must refer to available runtime bindings; type declarations alone do not establish runtime presence. Operators must also preserve conversion effects and exceptions. Parentheses and TypeScript-only wrappers delegate to their enclosed expression. Literal creation must preserve computed keys, spread protocols, and initializer effects.

Soundness policy:

- Static imports, local reexports, star reexports, namespace imports, and default exports must resolve to emitted runtime targets and exported names. Missing targets fail dead code elimination invariants.
- Dynamic import literals and `import.meta.resolve()` keep dependency metadata when they survive. Dead literals disappear with removed code. Unsupported `import.meta.resolve()` shapes fail during scanning.
- Package `exports`, package `imports`, and conditional exports use the shared TypeScript module resolver before dead code elimination. dead code elimination consumes resolved artifact references and does not re-resolve emitted local paths.
- Class static blocks, top-level await, control flow, unknown statements, calls, property reads, element access, computed keys, and getters are effectful unless a narrower proof exists.
- Object literals with computed names remain live unless both key evaluation and conversion to a property key are proven harmless. Literals, dominating constant aliases, and bounded primitive computations can supply this proof. Writable global names such as `Symbol` do not establish purity or primitive results; unknown key values retain possible coercion effects and exceptions. Imported keys can use proven primitive `const` exports and fixed default exports, including snapshots computed by dependency-local functions. Reads through exported objects remain unknown because consumers can replace their fields. The dependency graph and initializer prefix must establish that the imported binding is ready. Captured reads also require safe initialization of the consumer’s dependencies. Cycles, unresolved dependencies, and unknown initialization effects retain the read.
- Named imports and re-exports can bypass a module that only forwards unchanged names from a local module containing function declarations. Namespace and dynamic imports keep their module identity. Side-effect-only imports and side-effecting files preserve runtime evaluation. Dead specifier imports become bare imports, and files reached by surviving bare imports are retained.
- Declaration companions and source maps with missing physical sources do not decide runtime liveness. Runtime liveness is based on emitted artifact targets, and missing runtime targets fail invariants.

Unknown code is live by default. Unknown imports preserve affected declarations or fail before publish. More aggressive removal needs a static proof or explicit trust configuration.

Preparation removes unreachable statements after unconditional abrupt completion, including branches and `try`/`finally` blocks. Declarations remain when needed to preserve hoisting and lexical scope. Conditions on proven fresh objects and local instances simplify without invoking coercion hooks. Discarded object literals reduce to their ordered initializer effects, honoring existing purity proofs and leading call annotations. Spreads, unknown key coercion, and class name inference remain observable. Annotation text inside arguments or function bodies does not mark an outer call pure.

Number arithmetic, exponentiation, bitwise operations, and shifts preserve native numeric conversion. Concatenation, relational comparisons, and coercive equality fold only proven primitive operands, including exact BigInt/string comparisons. Object coercion hooks remain at runtime. Bounded partial evaluation folds BigInt arithmetic, including local recursive computations. Mixed number/BigInt arithmetic, BigInt division by zero, and computations exceeding the magnitude budget remain at runtime. Dynamic imports can prune sibling exports when a stable callable `then` export provably ignores its namespace receiver; receiver-dependent and unknown `then` exports retain the namespace.

Function-local `var` evaluation initializes bindings before executing the body and shares their state across blocks and loops. Duplicate variable or parameter declarations and `arguments` aliasing remain unknown. Empty base constructors can disappear while argument and class-definition effects remain. Conditions with proven outcomes can select branches even when evaluating the condition has effects; those effects and exceptions stay in order. An empty conditional reduces to its condition effects. Empty `do...while` loops disappear only when the condition is proven harmless and false. Calls in ES modules can drop trailing arguments when a stable local declaration leaves those parameters unused, cannot observe the argument list, and the omitted expressions are effect-free.

Runtime preparation first validates syntax with `oxc-parser`, including early errors that TypeScript's AST can represent. Preparation leaves invalid sources unchanged. Sources whose module format is ambiguous must parse as both modules and CommonJS before preparation can change them. Declaration files use the declaration graph and skip runtime preparation.

Binding reference queries reuse results until any source in the compiler program changes.
Syntax checks reuse results for unchanged compiler snapshots. Local preparation
skips sources that have reached a fixed point until their syntax changes. External
purity proofs follow the requested export path without inspecting unrelated namespace members.
Import origin checks reject local names absent from the file's import bindings
before requesting symbol analysis.

CLI commands can reuse dead-code elimination results across processes when linked
inputs, observed compiler files, and the tool build match. Packtory keeps one
recent result in the workspace's `node_modules/.cache/packtory` folder.
Deleting the cache is safe. Packtory recomputes missing, stale, or invalid
results and still runs publish checks.

The same classifier serves three purposes:

1. **Gating tree-shaking** per file (above).
2. **Generating the `sideEffects` field** of the published manifest (`computeSideEffectsField`):
    - All files pure → `"sideEffects": false`
    - Some files impure → `"sideEffects": ["./impure.js", ...]` (sorted)
    - All files impure → omit the field
3. **The opt-in `noSideEffects` check**, which fails the build on any impure file not on an allow-list.

A user-provided `sideEffects` in `additionalPackageManifestAttributes` always wins.

### 6.6 Dependency metadata recomputation

After declaration removal, dead code elimination walks the transformed code and rebuilds the dependency metadata that later stages consume. Local `directDependencies`, external package dependencies, linked sibling bundle dependencies, and substituted source-path records are kept only when a surviving static import, re-export, dynamic literal import, or `import.meta.resolve('<static-string>')` still references them.

Runtime imports converted to bare imports still count, because the target module must continue to evaluate. Removed type-only imports and imports inside removed declarations no longer seed manifest `dependencies`, `peerDependencies`, `noDevelopmentDependencyImports`, `noUnusedBundleDependencies`, or vendoring roots.

### 6.7 File pruning

After metadata recomputation, dead code elimination prunes pure runtime code files that no surviving resource can reach and that have no surviving behavior of their own. The retention walk starts from public roots, explicit resources, generated manifests, declarations, assets, files with surviving bindings, files with top-level side effects, and surviving local dependency edges.

This pass only drops runtime code files whose removal is proven safe. Files that may need module evaluation are kept, even when their import specifiers were reduced to a bare import. When a runtime code file is pruned, its paired `.map` target is pruned with it unless that map was explicitly included.

### 6.8 Source-map recomposition

When a `.map` file is paired with a code file the analyzer transformed, packtory rebuilds the map so the published version still maps back to the _original_ sources at the new line/column positions.

Algorithm:

```text
recomposeSourceMap(originalMap, textTransform):
    trace ← TraceMap(originalMap)
    origIdx ← line-column index over textTransform.originalCode
    newIdx  ← line-column index over textTransform.transformedCode
    gen ← new GenMapping()
    for each (genLine, genCol, src, origLine, origCol) in trace:
        oldOffset ← lineColumnToOffset(origIdx, genLine, genCol)
        newOffset ← translateGeneratedOffset(oldOffset, textTransform.atoms)
        if newOffset is undefined:        # the position was deleted
            skip
        newPos ← offsetToLineColumn(newIdx, newOffset)
        addMapping(gen, generated=newPos, source=src, original=(origLine, origCol))
    return JSON with re-encoded mappings
```

Linking and dead-code elimination share the `source-transformation` module. Import replacements use offsets from the existing AST and assemble text from retained ranges. Runtime preparation applies edits once through ts-morph. Declaration removal retains ts-morph's formatting behavior and derives edits from the before/after text. Each path records unchanged character ranges: `(originalStart, originalEnd, newStart)`.

`@jridgewell/trace-mapping` re-encodes the translated mappings. Only surviving mappings from the input map are retained, including their original source and name indices. Source paths, `sourceRoot`, and embedded source content are preserved without requiring authored files on disk.

Malformed source maps are passed through unchanged rather than dropped. Files with no `.map` are a no-op.

## 7. Stage: Checks

After dead-code elimination, the full set of `AnalyzedBundle`s is fed through the configured check rules. Most rules inspect the analyzed bundles directly; `typeScriptIntegrity` additionally materializes the generated `package.json` in memory and audits the emitted package surface. Every check is opt-in. They are documented end-to-end in the [readme](../readme.md#checks); the interesting architectural points are:

- Checks see the bundles **after dead-code elimination**, so e.g. `noUnusedBundleDependencies` correctly reports a `bundleDependencies` entry whose imports have been tree-shaken away.
- Rules are independent and run in arbitrary order; failures are aggregated into a single error.
- `typeScriptIntegrity` checks that emitted runtime entry points and declaration files resolve correctly for TypeScript consumers.

## 8. Stage: Version Manager

Per bundle, the version manager produces a `VersionedBundle` and a `package.json`.

### Dependency distribution

This is the step that decides what ends up in `dependencies` vs `peerDependencies`. There are two sources of dependencies:

1. **Sibling bundles** that the linker substituted. For each, look up whether the user declared the sibling under `bundleDependencies` (→ `dependencies`) or `bundlePeerDependencies` (→ `peerDependencies`), then pin to the sibling's current version.
2. **External `node_modules` imports** seen during scanning. For each, look the name up in `mainPackageManifest` and copy the version range from whichever of `dependencies` / `peerDependencies` declared it (peer wins).

### Specifier classification , refusing to ship junk

Before accepting an external dependency's version, packtory passes it through `npm-package-arg` and classifies the result:

| Specifier example                             | Classification             | Behaviour                           |
| --------------------------------------------- | -------------------------- | ----------------------------------- |
| `^1.2.3`, `1.x`, `latest`, `npm:alias@1.0.0`  | `registry`                 | accepted                            |
| `file:./foo.tgz`, `link:../lib`, `./relative` | `mutable` (file/directory) | rejected unless allow-listed        |
| `git+ssh://…`, `https://…/foo.tgz`            | `mutable` (git/remote)     | rejected unless allow-listed        |
| `workspace:*`, `portal:./x`                   | `malformed`                | always rejected with a clear reason |

The rationale: a published package whose `dependencies` point at a `workspace:*` or `file:` specifier will install fine on the author's machine and break for everyone else. `allowMutableSpecifiers` exists for the rare legitimate case (vendored fork pointing at a tag).

### Manifest assembly

`buildPackageManifest` composes the final `package.json` in this order: user-provided `additionalAttributes` first, then the auto-emitted `sideEffects` field (only if the user didn't provide one), then the _non-overridable_ identity fields (`name`, `version`, `main`, `type`, `dependencies`, `peerDependencies`, `types`). The serializer emits keys in a deterministic order so byte-identical runs produce byte-identical manifests , which matters for automatic versioning (§9).

## 9. Stage: Bundle Emitter, automatic version detection

In _manual_ versioning, the configured version is used verbatim. In _automatic_ mode, packtory decides for itself whether to bump.

Publish preparation reuses a single current-version lookup for version selection and version-provider callbacks. Confirmed current-head publications skip that lookup. Artifact comparisons, exact target verification, and publish recovery perform independent registry reads.

Publication, diff, release analysis, and release planning share the preparation stage. Publication waits for every package to prepare successfully before publishing. The other operations project prepared package results and preserve successful projections when preparation or projection partially fails. Preparation failures retain precedence over projection failures.

If a dependency generation fails, packages in later generations are skipped, even when they do not depend on the failed package. Progress output names each skipped package and its reason; the failure summary includes skipped packages in its total.

Each reported operation owns its report collector through an asynchronous scope. Stage observations feed that collector directly; public progress listeners continue to receive events independently. Report collection ends when the operation settles, including on failure. Reports remain lazy and memoized.

### The algorithm

```text
automaticPublish(bundle):
    latest ← registry.fetchLatestVersion(bundle.name)
    if latest is Nothing:
        publish bundle at minimumVersion (default 0.0.1)
        return
    candidate ← versionManager.addVersion(bundle, version=latest.version)
    tarball   ← registry.fetchTarball(latest.tarballAddress)
    remoteFiles ← extractPackageTarball(tarball)
    if compareFileDescriptions(candidate.files, remoteFiles) is equal:
        return # already-published
    target ← versionManager.increaseVersion(candidate)  # patch bump
    exact ← registry.fetchVersionReleaseMetadata(bundle.name, target.version)
    if exact exists:
        exactFiles ← extractPackageTarball(registry.fetchTarball(exact.tarballAddress))
        if compareFileDescriptions(target.files, exactFiles) is not equal:
            fail # target version already exists with different artifacts
        if exact.latestVersion is not target.version:
            fail # target version exists but is not latest
        return # already-published
    publish target
```

Key properties:

- **Byte-identical comparison.** `compareFileDescriptions` sorts both file lists by `filePath` and checks every file for equality. The `package.json` produced by the serializer is deterministic, so a no-op rebuild yields a no-op publish.
- **Only patch bumps.** packtory's worldview is "every release could be breaking anyway, so semver minor/major distinctions are noise". The argument: with enough consumers, every observable behaviour , an error message string, log ordering, the shape of a thrown object, even timing , becomes load-bearing for someone (Hyrum's Law). The author's intended public contract and consumers' actual contract are different sets, so a "patch" by the author can be a breaking change for a consumer, and the major/minor/patch trichotomy is a fiction in practice. This drastically simplifies the algorithm: there is exactly one operation, `semver.inc(v, 'patch')`.

    [![xkcd 1172: Workflow](https://imgs.xkcd.com/comics/workflow.png)](https://xkcd.com/1172/)
    _xkcd 1172, "Workflow": every change breaks somebody's workflow, so pretending otherwise just hides the risk behind a bump-level._

- **The tarball is the source of truth.** packtory does _not_ trust the registry's metadata (size, shasum). It downloads and unpacks, then compares contents. This catches "I republished the same version after editing a file" anomalies that show up in some registries.

### Provenance and OIDC

If `publishSettings.access === 'public'` and `provenance.type === 'automatic'`, the emitter asserts that the CI environment's repository URL matches `package.json#repository.url` _before_ publishing (`assertRepositoryCoherence`), then delegates the actual sigstore signing to `libnpmpublish`. The npm trusted-publishing token exchange is a separate OIDC resolver. Neither is on the hot path for this doc; see [supply-chain.md](./supply-chain.md) for the full story.

## 10. Stage: Pack Emitter , on-disk artifacts

`packtory pack` and the programmatic `packPackage(configuration, options)` share the same pipeline as `publish` through every prior stage (validation, resource resolution, linking, dead-code elimination, checks, version manager). What changes is the terminal stage: instead of comparing against a registry tarball and uploading, the Pack emitter takes the produced `VersionedBundleWithManifest` for the requested package and writes it to disk in one of three formats.

### Why it exists

The bundle / link / dead code elimination / checks pipeline produces an artifact that is correct, minimal, and tree-shaken , and that work is just as valuable when the destination isn't an npm registry. AWS Lambda functions want zips. Container builds want directories. Release archives want tarballs. `pack` exposes the same artifact through a different sink so none of that pipeline work has to be re-implemented per destination.

`pack` is also intentionally decoupled from automatic versioning. The registry is the source of truth for "what version comes next" , once you take the artifact off the registry path, there is no source of truth, so the caller has to supply a version. The command line interface defaults the stamp to `0.0.0`; the API requires it explicitly.

### Formats

Three writers, one interface (`packEmitter.pack({ bundle, format, outputPath, vendorEntries, extraFiles })`):

- **`zip`** , produced via `fflate` with maximum compression. Entry metadata is fully deterministic: every file is stamped with a fixed 1980-01-01 modification time, the Unix OS marker, and a fixed mode (`0644` for regular files, `0755` for executables). This makes byte-identical inputs produce byte-identical archives, which matters for reproducible-build claims and for Lambda's content-hash-based deduplication.
- **`tar`** , the same gzipped tarball shape the publish path would upload, just written to a path instead of streamed to a registry.
- **`folder`** , the artifact expanded onto disk. `outputPath` is treated as the target directory; files are written via the file manager's `writeBinaryFile`, executables get their bit set, and the layout mirrors what would be inside the zip/tar.

### Vendor materialization

The `--vendor-dependencies` / `vendorDependencies: true` flag turns the artifact into a self-contained drop. The materializer walks the consuming project's `node_modules` starting from every external dependency the linker recorded for the target package. For each visited package:

- Resolves the package's real on-disk path via `fs.realpath`, which transparently handles npm's flat-with-symlinks layout, yarn-classic's nested layout, and pnpm's `node_modules/.pnpm` store with the `node_modules/<name>` symlinks. Resolution walks ancestor folders from the package's `sourcesFolder` upward until a matching `node_modules/<name>` is found.
- Reads the resolved package's `package.json` and extracts both `dependencies` and `peerDependencies` to enqueue. Both are followed so the closure ends up self-contained.
- Records every file under the package as a `VendorEntry` , a `{ sourceAbsolutePath, targetRelativePath, isExecutable }` reference. Files are referenced by path, not slurped into memory, so binary assets, native modules, and large blobs flow through without ever being decoded. Nested `node_modules` directories inside a visited package are skipped , each transitive dependency is visited independently from the project's top-level layout.
- Recurses until a fixed point (every reachable dependency visited exactly once).

The collected entries are passed to the artifact writers alongside the bundle's own files; the writers copy them into `node_modules/<name>/...` inside the artifact (or write directly for `folder`).

**Bundle-dependency materialization** uses the same mechanism. A package the linker had previously substituted via cross-package import rewriting (§5) would, in a publish flow, ship without that sibling's source , the consumer's `npm install` would pull it from the registry. In a pack-with-vendor flow there is no consumer install, so the sibling has to be inside the artifact. The materializer treats `bundleDependencies` like any other dependency and copies the resolved sibling's files into `node_modules/`. The cross-package imports the linker rewrote during §5 (`./lib/foo.js` → `pkg/foo.js`) then resolve naturally once the sibling exists under `node_modules/package/`.

**Strict peer-dependency check.** When `vendorDependencies` is on, every `peerDependency` declared by a vendored package , whether the vendored package is a sibling bundle or a vendored external , must be satisfied by another package in the same vendor closure. Peers cannot fall through to an ambient install at runtime, because there is no install. An unsatisfied peer is reported as `peer-dependencies-unsatisfied` with the offending package and peer names, and pack exits 1. This is policy, not a transport limitation: silently shipping an artifact whose peer expectations are unmet would defer the failure to runtime in someone else's environment.

### Failure modes specific to pack

The pack outcome's `PackFailure` discriminated union carries the union of the inherited resolve/link/checks failures plus three pack-specific variants:

- `package-not-found` , the `<package>` argument doesn't match any configured package name.
- `bundle-dependencies-unsupported` , the target package declares `bundleDependencies` but `--vendor-dependencies` is off. Without vendoring there is nowhere to put the sibling, so the request is rejected up front instead of producing a broken artifact.
- `peer-dependencies-unsatisfied` , see the strict peer check above.

All three are produced before any bytes are written, so a failed `pack` never leaves a partial artifact behind.

## 11. Putting it all together

A worked example: `image-resizer-command-line-interface` bundles `image-resizer-lib`.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {
    'primaryColor': '#6366f1',
    'primaryTextColor': '#fff',
    'primaryBorderColor': '#4338ca',
    'lineColor': '#6366f1',
    'actorBkg': '#6366f1',
    'actorBorder': '#4338ca',
    'actorTextColor': '#fff',
    'actorLineColor': '#6366f1',
    'signalColor': '#1f2937',
    'signalTextColor': '#1f2937',
    'noteBkgColor': '#fef3c7',
    'noteTextColor': '#92400e',
    'noteBorderColor': '#f59e0b',
    'sequenceNumberColor': '#fff',
    'labelBoxBkgColor': '#ec4899',
    'labelBoxBorderColor': '#be185d',
    'labelTextColor': '#fff'
}}}%%
sequenceDiagram
    participant CFG as Config
    participant SCH as Scheduler
    participant LIB as image-resizer-lib
    participant command line interface as image-resizer-command-line-interface
    participant ELIM as Dead-Code Eliminator

    CFG->>SCH: validated config + reversed graph
    Note over SCH: generation 0 = {lib}
    SCH->>LIB: resolve + link (no siblings yet)
    LIB-->>SCH: LinkedBundle(lib)
    Note over SCH: generation 1 = {cli}
    SCH->>command line interface: resolve + link (siblings: [lib])
    Note over command line interface: imports rewritten<br/>./lib/index.js → image-resizer-lib/index.js
    command line interface-->>SCH: LinkedBundle(cli)
    SCH->>ELIM: eliminate([lib, cli])
    Note over ELIM: 1. local reachability per bundle<br/>2. cross-bundle seeds from cli → lib<br/>3. final reachability with seeds<br/>4. transform & recompose maps
    ELIM-->>SCH: AnalyzedBundle(lib), AnalyzedBundle(cli)
    Note over SCH: → checks → version → publish
```
