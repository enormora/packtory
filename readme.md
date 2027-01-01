# packtory

_Effortless code bundling and publishing for npm packages_

🚀 **Simplify and Automate Your Code Bundling and Publishing Workflow with packtory** 🚀

Tired of restrictive monorepo conventions? Fed up with complex workspace setups? Want your monorepo to feel as smooth as a single codebase, effortlessly referencing local files? Think semantic versioning (semver) adds unnecessary complexity, and every version should be treated as potentially breaking anyway? Look no further.

Say goodbye to:

- 🔗 Cumbersome workspaces
- 📦 Dependency linking during development
- 🙅‍♂️ Manual file selection (e.g. via `.npmignore` or `files`)
- 📄 Shipping unnecessary files (e.g. build configs, tests)
- 🔄 Manual versioning

## 🌟 **Introducing packtory: Your Code Organization and Packaging Game Changer** 🌟

**Key Features:**

- **Organize with Freedom**: Manage your monorepo without confining conventions or workspace limitations. packtory simplifies it, just like a single codebase.
- **Effortless Dependency Bundling**: Forget manual dependency linking. packtory automatically detects and bundles dependencies, freeing you to focus on your code.
- **Clean and Efficient Packaging**: Package only essential files, excluding development dependencies, CI configurations, and tests. Keep your npm package clean and efficient.
- **Revolutionary Automatic Versioning**: Choose manual versioning or let packtory handle it. In automatic mode, it calculates versions intelligently, ensuring reproducibility without complexity.
- **Seamless CI Pipeline Integration**: Easily integrate packtory into your CI pipelines for automatic publishing with every commit. No more intricate checks to decide what to publish.
- **On-Disk Artifacts for Non-Registry Targets**: Produce a single configured package as a zip, tarball, or expanded folder - ideal for AWS Lambda deployments, container builds, and any workflow where the destination isn't an npm registry.

![packtory publish: five packages, one command, no manual versioning](documentation/publish-example.gif)

## Quick Start

The quickest way to leverage packtory is through its command-line interface (command line interface).

**Installation:**

```bash
npm install -D @packtory/cli
```

**Configuration:**

Create a configuration file named `packtory.config.js` in your project's root:

Your root `package.json` must declare `"type": "module"`. `packtory` only supports ESM package manifests.

```js
import path from 'node:path';
import fs from 'node:fs';

const npmToken = process.env.NPM_TOKEN;

export const configuration = {
    // `registrySettings` is only required to publish (non-dry-run). Pack, dry-run publish,
    // release-diff and release analysis read registry metadata anonymously when omitted.
    ...(npmToken === undefined
        ? {}
        : { registrySettings: { authentication: { type: 'bearer-token', token: npmToken } } }),

    // Common settings shared among packages
    commonPackageSettings: {
        sourcesFolder: path.join(process.cwd(), 'dist/'),
        mainPackageManifest: fs.readFileSynchronous('./package.json', { encoding: 'utf8' }),
        publishSettings: { access: 'public' }
    },

    // Define your packages
    packages: [
        {
            name: 'first-package',
            publicEntries: { main: { source: { javaScript: 'first.js' }, specifiers: [ '.' ] } }
        },
        {
            name: 'second-package',
            publicEntries: { main: { source: { javaScript: 'second.js' }, specifiers: [ '.' ] } },
            bundleDependencies: [ 'first-package' ]
        }
    ]
};
```

**Publishing:**

Execute the following command from the root of your project, no worries it runs in dry-run mode by default:

```bash
npx packtory publish
```

To send the next release to npm's staging area instead of publishing it live:

```bash
npx packtory publish --no-dry-run --stage
```

Staged publishing is npm-only. The package must already exist on npm, and automatic versioning in stage mode must be able to list pending staged versions before it picks the next version.

For a reviewed release PR flow, use `release-pull-request`:

```bash
npx packtory release-pull-request maintain --no-dry-run
npx packtory release-pull-request validate
npx packtory release-pull-request authorize-publish
```

`release-pull-request maintain` prepares changelog updates with the shared release planning logic, creates a GitHub-signed commit on the configured release branch, and creates or updates the release PR. `release-pull-request validate` checks that release PRs only change configured changelog output files and are not batched with other PRs in a merge queue. `release-pull-request authorize-publish` lets a publish workflow proceed only when the current commit, or a manually supplied PR number, is a merged valid release PR.

After a release PR merge, `release` can publish changed packages and create package tags and GitHub releases through the GitHub API:

```bash
npx packtory release --publish --tag --push --github-release --no-dry-run
```

`release` reads `GH_TOKEN` when set, otherwise `GITHUB_TOKEN`. Tags and GitHub releases are created remotely through the GitHub API; the command does not commit changelog files or run local Git tag and push commands.

Release PR commits are authored through the GitHub credential from `GH_TOKEN` or `GITHUB_TOKEN`, so GitHub can mark them verified when the credential supports signed API commits. This allows release PRs to merge into branches that require signed commits without local Git signing setup.

The optional `releasePullRequest.githubActionsContinuousIntegration` config enables the GitHub Actions `GITHUB_TOKEN` workaround: Packtory cancels stale dispatched runs, dispatches the configured workflow on the release branch, waits for the fresh run, and mirrors the configured job names back as commit statuses. Dispatched validation runs on the release branch skip maintenance to avoid recursive release PR updates. Leave it unset when your release branch update already triggers normal PR or push workflows, for example through a GitHub App token, a PAT, a human update, or another CI system.

For more details about the command line interface application have a look at the [full documentation](./source/packages/command-line-interface/readme.md).

## Concept

### Bundling

Packtory guarantees minimal packages with:

- No published `devDependencies`
- No unnecessary files, including CI configurations

**How Bundling Works:**

1. All source files referenced from the configured roots are resolved into a graph. Both static `import` / `export … from` / `require` / `import(...)` literals and `import.meta.resolve('<static-string>')` call sites are recognized; the argument to `import.meta.resolve` must be a single static string literal - dynamic expressions are rejected.
2. Imports of `node_modules` and node built-ins are detected and tracked to create a minimal `package.json` later. When `import.meta.resolve(...)` points at a file inside a `node_modules` package, the owning package is added as a dependency; individual files inside the package are not tracked.
3. If bundle dependencies are given, some import statements will be rewritten. For example, if a file in package `first` imports a file in package `second`, the import statement will be rewritten accordingly (e.g., from `import bar from './bar.js'` to `import bar from 'second/bar.js'`).
4. A `package.json` will be generated, and the version numbers of `node_modules` will be taken from the `mainPackageManifest` provided in the configuration.

### Publishing

**How Publishing Works:**

Packtory supports two versioning modes:

1. **Automatic Versioning (Default) 🔄:**
    - Fetch the version details of the latest information available from the registry.
    - Download and extract the tarball of the latest version in-memory.
    - Compare the contents of all files from the downloaded tarball with the contents of all files resolved from the bundler:
        - If all files are the same, no new version is needed.
        - If there are any differences, increase the latest version number by one (patch version), generate a new `package.json`, verify that the exact target version is not already published with different artifacts, smoke-import public runtime exports from the generated package layout, create a tarball, and publish the new version.
    - If no version is available in the registry, an initial version will be built and published with version `0.0.1` (default but can be changed in the configuration).

2. **Manual Versioning:**
    - Provide the exact version number in the configuration with `{ automatic: false, version: '1.2.3' }`.
    - Or provide an async callback with `{ automatic: false, provideVersion }`.
    - Or derive the exact version with a named source, such as `{ automatic: false, source: 'pull-request-labels' }`.
    - `provideVersion(input)` runs after Packtory has calculated the package attribution files. The input contains `packageName`, `currentVersion`, `changedManifestFields`, `targetSourceFiles`, `ignoredAttributionPaths`, `registrySettings`, and `stage`. `changedManifestFields` names the generated `package.json` fields that differ from the published version, such as `engines` or `dependencies.react`. It is `undefined` when Packtory did not compare the package with a published version.
    - The returned version is validated like a static manual version. Returning `currentVersion` keeps the package on the current registry version when no release is needed.
    - Version sources are still manual versioning from Packtory's perspective because the source chooses the exact version. Packtory's automatic mode is reserved for artifact comparison plus patch bumps.
    - Before publishing, Packtory verifies the exact chosen version, then smoke-imports public runtime exports from changed generated artifacts. A version that already exists with different artifacts, or exists without being tagged `latest`, fails before any publish write starts.

```javascript
versioning: {
    automatic: false,
    async provideVersion({ currentVersion, targetSourceFiles }) {
        const touchedRuntimeSource = targetSourceFiles.some((filePath) => {
            return filePath.startsWith('source/');
        });
        return touchedRuntimeSource ? '1.2.4' : (currentVersion ?? '1.2.3');
    }
}
```

For pull request label based numbering, use the built-in source:

```javascript
versioning: {
    automatic: false,
    source: 'pull-request-labels'
}
```

This source selects pull requests by the same published file and `package.json` field changes as changelog generation. It inspects their labels since the package's current version tag and applies `changelog.pullRequestLog.versionBumps`. If none of these labels causes a bump, it uses the labels of all pull requests that touch the package attribution files. If no attributed pull request has a matching label, it returns the current version.

### Pack (on-disk artifacts)

`packtory publish` is the registry-driven workflow; `packtory pack` is the disk-driven complement. Use it whenever you need the same bundled, dead-code-eliminated, linked output as a published package, but the destination is something other than an npm registry - AWS Lambda functions, Docker build contexts, OCI image layers, archived release artifacts, or local inspection of what would have been published.

`pack` reuses the same validate → resolve → link → checks pipeline as the other commands. What changes is the emit stage:

- **Format**: `zip` (the format AWS Lambda accepts directly, with deterministic metadata for byte-identical builds), `tar` (the same gzipped tarball shape `publish` would upload), or `folder` (the artifact expanded into a directory).
- **Output path**: where to write the archive or, for `folder`, the directory to populate.
- **Version**: stamped into the generated manifest. Defaults to `0.0.0` - `pack` is intentionally decoupled from the registry-driven automatic versioning, so the caller decides the version (often the CI build's release tag).
- **Vendor dependencies**: an opt-in `--vendor-dependencies` (command line interface) / `vendorDependencies: true` (API) flag materializes every transitive runtime dependency from the local `node_modules` directly into `node_modules/` inside the artifact. This is what makes the output self-contained for runtimes that cannot run `npm install` (AWS Lambda, distroless containers). Nested dependency versions and symlink layouts created by npm, yarn-classic, and pnpm are preserved. Packages declared in `bundleDependencies` are materialized too, with their original cross-package import paths preserved.
    External dependencies used by any package in the internal bundle dependency tree are included, using that package's source folder to resolve installed dependencies.
    The artifact's top-level manifest omits runtime dependency declarations but retains peer dependency metadata so TypeScript can identify matching standalone and bundled package copies.

Use `pack --all --format folder --out <path>` to build every configured package into child folders below one output root. The layout follows npm package names: `package-a` writes to `<path>/package-a`, and `@scope/package-a` writes to `<path>/@scope/package-a`. The output root may already exist when it is a directory, but each package child folder must not already exist.

```bash
npx packtory pack image-resizer-command-line-interface --format zip --out ./dist/image-resizer-command-line-interface.zip --vendor-dependencies
npx packtory pack --all --format folder --out ./dist/packages
```

See the [command line interface documentation](./source/packages/command-line-interface/readme.md) for the full flag reference and the programmatic API in [`packtory`](./source/packages/packtory/readme.md) for `packPackage(configuration, options)`.

For a deeper look at the pipeline, the package graph, parallel scheduling, the tree-shaking algorithm, import-path rewriting, and automatic version detection, see [How it works under the hood](./documentation/how-it-works.md).

## Configuration

Export `configuration` or an asynchronous `buildConfiguration` function from `packtory.config.js`.

Configuration names use full spellings. The loader translates published configuration exports and fields at its boundary. Use these names in owned configuration code:

| Previous name                                        | Current name                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------ |
| `config`, `buildConfig` exports                      | `configuration`, `buildConfiguration`                        |
| `registryUrl`, `auth`                                | `registryAddress`, `authentication`                          |
| `mainPackageJson`, `additionalPackageJsonAttributes` | `mainPackageManifest`, `additionalPackageManifestAttributes` |
| `exportPackageJson`                                  | `exportPackageManifest`                                      |
| Root `js`, interface `bins`                          | Root `javaScript`, interface `executables`                   |
| `maxBundleSize`, `noDevDependencyImports`            | `maximumBundleSize`, `noDevelopmentDependencyImports`        |
| `sbom`, `prLog`                                      | `softwareBillOfMaterials`, `pullRequestLog`                  |
| `auto`, `env`, `npm-oidc`                            | `automatic`, `environment`, `npm-open-identity-connect`      |
| `inherit-publish-auth`                               | `inherit-publish-authentication`                             |

Commands use `configuration inspect` and `release-pull-request`. Standard npm manifest fields, environment variables, and external package names retain their required spellings.

The configuration for `packtory` is an object with the following properties:

1. **`registrySettings`** (Optional):
    - Only required to publish in non-dry-run mode. Pack, dry-run publish, release-diff and release analysis read registry metadata anonymously when `registrySettings` (or its `authentication`) is omitted. Non-dry-run publish fails fast with one config error before any package is built when `authentication` is missing.
    - `authentication` (Optional): the credentials used to read metadata and/or publish.
    - `registryAddress` (Optional): a custom registry URL.
    - Supported publish auth strategies:
        - `type: 'bearer-token'` with a `token`
        - `type: 'basic'` with `username` and `password`
        - `type: 'npm-open-identity-connect'` for npm trusted publishing token exchange
    - `authentication` supports two forms:
        - Shorthand: one auth strategy used for both publish and metadata access
        - Expanded: `{ publish, metadata }`
    - Supported metadata modes:
        - `'inherit-publish-authentication'`
        - `'anonymous'`
        - `'automatic'`
        - explicit bearer/basic auth
    - `packtory` does not read `.npmrc`; provide auth explicitly in `packtory.config.js`.
    - To keep environment-variable reads lazy, gate `registrySettings` on the env var inside `buildConfiguration`:
        ```js
        const npmToken = process.env.NPM_TOKEN;
        return {
            ...(npmToken === undefined
                ? {}
                : { registrySettings: { authentication: { type: 'bearer-token', token: npmToken } } })
            // …
        };
        ```

2. **`commonPackageSettings`** (Optional):
    - Defines settings that can be shared for all packages.
    - Allowed settings: `sourcesFolder`, `mainPackageManifest`, `includeSourceMapFiles`, `additionalFiles`, `additionalPackageManifestAttributes`, `publishSettings`.

3. **`checks`** (Optional, Object):
    - Toggles and configures the cross-package checks that run after every bundle has been linked. Lives at the top level (not inside `commonPackageSettings`) because every check operates over the full set of bundles. See [Checks](#checks).

4. **`changelog`** (Optional, Object):
    - Configures changelog generation and outputs for `packtory changelog` and `packtory release-pull-request maintain`.
    - If omitted, `packtory changelog` prints grouped Markdown to the pager and writes no files.
    - `pullRequestLog` passes changelog behavior into `@pr-log/core`.
    - `pullRequestLog.validLabels` extends or overrides the default pull request label to changelog section mapping.
    - `pullRequestLog.ignoredLabels` skips pull request labels during changelog attribution.
    - `pullRequestLog.versionBumps` configures the `major`, `minor`, and `patch` label groups used by `versioning.source: 'pull-request-labels'`.
    - `pullRequestLog.dateFormat` customizes rendered changelog dates.
    - Set `pullRequestLog.collapseDependencyUpgrades` to `true` to combine version chains, keep the highest target version across repeated dependency upgrades, and group repeated maintenance titles on the `upgrade` label. Custom collapse rules run first. The default is `false`.
    - `pullRequestLog.collapseRules` groups repeated pull request entries with a configured label, regular expression, replacement, and optional chain, highest-version, or same-title collapse fields.
    - `pullRequestLog.labelLookupIntervalMilliseconds` and `pullRequestLog.maximumRateLimitRetryCount` tune GitHub label lookup timing and retry behavior.
    - `targetScopedLabelPattern` customizes package-specific labels. It must contain `{targetName}` and `{label}`.
    - `packageTagFormat` customizes package tag lookup for changelog base refs. `explicitBaseReference` uses one fixed base ref instead.
    - `outputs` is a non-empty array of:
        - `{ kind: 'repository-file', path: 'CHANGELOG.md' }`: writes one grouped changelog at a repository-relative path.
        - `{ kind: 'package-file', path: 'CHANGELOG.md' }`: writes one package-specific changelog below each changed package's effective `sourcesFolder`.
        - `{ kind: 'package-file', paths: { 'package-a': 'packages/package-a/CHANGELOG.md' } }`: writes package-specific changelogs to explicit repository-relative paths. Every changed package must have a configured path.
        - `{ kind: 'github-release' }`: prints grouped release-body Markdown to the pager. Remote GitHub release creation is not implemented by `packtory changelog`.
    - `outputs` can be omitted when only `pullRequestLog` or base-ref settings are configured.
    - Output paths must be safe relative paths. Absolute paths and parent-traversing paths are rejected.
    - Duplicate `github-release` outputs, duplicate repository-file paths, and package-file destinations that resolve to the same file are rejected.
    - Generated changelog files are ignored during pull request source attribution.
    - Generated `package.json` changes are attributed to manifest inputs, including root `package.json` fields used through `mainPackageManifest` or `additionalPackageManifestAttributes`. A pull request that touches no other package source is only listed when it modifies a root `package.json` field that differs between the published and the generated `package.json`. Development-only changes, such as `devDependencies`, are omitted.
    - JavaScript files are attributed through referenced source maps when they have a `sourceMappingURL`. Without that reference, the JavaScript file itself is attributed.
    - Changelog outputs are not automatically added to package artifacts. Use `additionalFiles` when a package artifact should include a generated changelog.

5. **`packages`** (Required, Array):
    - An array of per-package configurations.
    - Each per-package configuration has the following settings:

    - **`name`** (Required, String):
        - Must be unique; the name of the package.

    - **`sourcesFolder`** (Required):
        - The absolute path to the base folder of the source files.
        - All other file paths are resolved relative to this path.

    - **`mainPackageManifest`** (Required):
        - The parsed content of the project's `package.json`.
        - It must contain `"type": "module"`.
        - Needed to obtain version numbers of third-party dependencies.

    - **`publicEntries`** (Object):
        - Name each entry and give it a `source` with a nonempty `specifiers` or `binNames` list, or both. Use `.` for the package export and `./name` for a subpath. Only JavaScript sources can declare `binNames`, and their scripts need a shebang.
        - A source can be assigned to a variable and reused directly. Different specifiers or executable names for the same source belong on the same entry.
        - `privateEntries` maps names directly to sources packaged for internal use without module exports or executable names. It is optional and requires a public entry when it contains sources.
        - A root can contain `javaScript` with an optional `declarationFile`, `json` pointing to a `.json` file, or only `declarationFile` pointing to a `.d.ts`, `.d.mts`, or `.d.cts` file.
        - JSON roots emit direct file exports. Declaration-only roots emit `types` exports without a runtime target, and their transitive declaration imports are included.
        - JavaScript and declaration sources seed dependency scanning. JSON sources are copied unchanged. List local files referenced by JSON separately.
        - On bin-only packages, `declarationFile` can describe package-level types for TypeScript annotations such as `import("package").Type` without exposing a runtime module.

        ```javascript
        const parserSource = { javaScript: 'dist/parse.js', declarationFile: 'types/parse.d.mts' };
        const workerSource = { javaScript: 'dist/parse-worker.js' };

        const parserPackage = {
            name: '@example/parser',
            publicEntries: {
                parser: { source: parserSource, specifiers: [ '.', './parse' ], binNames: [ 'parse' ] },
                schema: { source: { json: 'schema.json' }, specifiers: [ './schema.json' ] }
            },
            privateEntries: { worker: workerSource }
        };
        ```

        Use `publicEntries: {}` for file-only packages with their contents listed in `additionalFiles`. Each file is exported at its target path.

        ```javascript
        {
            name: '@example/tsconfigs',
            publicEntries: {},
            additionalFiles: [
                { inputFilePath: 'tsconfig.json', targetFilePath: 'tsconfig.json' },
                { inputFilePath: 'node.json', targetFilePath: 'presets/node.json' },
                { inputFilePath: 'readme.md', targetFilePath: 'readme.md' }
            ]
        }
        ```

        Consumers can extend `@example/tsconfigs/tsconfig.json` or `@example/tsconfigs/presets/node.json`. Files are copied unchanged; list every referenced local JSON file as a root or in `additionalFiles`. File-only packages use the same versioning and publishing settings as code packages. The main manifest still requires `"type": "module"`.

    - **Legacy entry settings**:
        - `roots` maps names to sources. `packageInterface.modules` and `packageInterface.executables` associate those names with exports and bins. `packageInterface.privateRoots` selects private names.
        - Without `packageInterface`, the sole root or `defaultModuleRoot` becomes the `.` export. Other roots use their packaged file paths as subpaths. Packtory can also expose files used by cross-package substitution.
        - `packtory configuration inspect` flags packages with implicit exports. To migrate, copy the existing manifest's `exports` keys and `bin` names to the matching sources in `publicEntries`. Move internal sources to `privateEntries` and remove `roots`, `defaultModuleRoot`, and `packageInterface`. File-only packages can keep `roots: {}` or move to `publicEntries: {}`.

    - **`includeSourceMapFiles`** (Optional, Boolean, Default: `false`):
        - If `true`, the bundler will look for and include source map files in the final package.

    - **`additionalFiles`** (Optional, Array of File Descriptions):
        - An array to add additional files to the package that are not automatically resolved.
        - Example: `{ inputFilePath: 'LICENSE', targetFilePath: 'LICENSE' }`.
        - If defined in both per-package and common settings, they are merged.
        - Code files (`.js`, `.cjs`, `.mjs`, `.jsx`, `.ts`, `.cts`, `.mts`, `.tsx`, `.d.ts`) are rejected: code that ships in the bundle must be reachable from a root so dependency, side-effect and dead-code analyses can run on it. If you need to ship code as a static asset (e.g. a template), give it a non-code extension like `.txt`.
        - `package.json` is reserved for packtory's generated manifest and cannot be used as an `additionalFiles.targetFilePath`.
        - `targetFilePath` must be a bundle-relative path. Absolute paths (POSIX `/foo` or Windows `C:\\foo`) and parent-traversing paths (`..`, `foo/../bar`) are rejected at config-validation time so a malicious or mistaken config cannot write outside the artifact target during `pack --format folder`.

    - **`additionalPackageManifestAttributes`** (Optional, Object):
        - An object to be merged directly into the generated `package.json`.
        - Useful for setting meta properties like `description` or `keywords`.
        - If defined in both per-package and common settings, they are merged.
        - The `scripts` key is rejected by default to prevent accidental shipping of npm lifecycle scripts (`preinstall`, `install`, `postinstall`, `prepare`, `prepublish`, `prepublishOnly`) - the canonical npm supply-chain attack vector. Set `publishSettings.allowScripts: true` on the resolved publish settings to opt in.
        - `exports`, `bin`, `main`, and top-level `types` are auto-managed by packtory and cannot be set here.

    - **`bundleDependencies`** (Optional, Array of Strings):
        - An array of package names to mark as dependencies, allowing the bundler to substitute import statements accordingly.
        - Substitution uses public entrypoints. Shared private authoring files stay local; `noDuplicatedFiles` still applies, including its explicit allowlists.

    - **`bundlePeerDependencies`** (Optional, Array of Strings):
        - Similar to `bundleDependencies` but represented as `peerDependencies` in the generated `package.json`.

    - **`checks`** (Optional, Object):
        - Per-package contribution to the configured checks. See [Checks](#checks). Each enabled check decides whether per-package overrides apply to it; rules without per-package configuration accept only an empty object for that key.

    - **`publishSettings`** (Required somewhere):
        - Controls how the package is published. Must be set in `commonPackageSettings` (as a default for every package), in every package entry, or both. If neither is set, validation rejects the config with `publishSettings must be set in commonPackageSettings or in every package`.
        - A discriminated union on `access`:
            - `{ access: 'public' }` - publishes the package as public on the registry. Only `'public'` allows provenance.
            - `{ access: 'restricted' }` - publishes the package as restricted (paid feature on npmjs.org for scoped packages). Provenance is not allowed in this mode.
        - When `access: 'public'`, an optional `provenance` field enables sigstore-signed [npm provenance attestations](https://docs.npmjs.com/generating-provenance-statements):
            - `provenance: { type: 'automatic' }` - let `libnpmpublish` detect the CI environment and generate the provenance statement. Currently supported CIs: GitHub Actions and GitLab CI.
            - `provenance: { type: 'file', path: './build/pkg.sigstore' }` - pass a pre-generated sigstore bundle. Use this for any CI not natively supported by `auto` mode (e.g. CircleCI, Jenkins, BuildKite). The bundle must have been signed against the exact tarball packtory builds; mismatches are rejected with a clear error.
        - Per-package `publishSettings` replaces the whole common-level block (no field-level merging) so the `access` ↔ `provenance` constraint stays internally consistent at every scope.
        - An optional `allowScripts` boolean is accepted on both branches and is `false` by default. It must be explicitly set to `true` to allow a `scripts` block in `additionalPackageManifestAttributes` to flow into the published `package.json`. This default-off behaviour exists to prevent shipping npm lifecycle scripts - the canonical supply-chain attack vector - and the opt-in lives on `publishSettings` (replace-merged per package) so it cannot be silently inherited from common settings.

**Note**: Per-package settings override or merge with common settings when both are defined.

This comprehensive configuration allows fine-tuning for individual packages and provides flexibility in defining dependencies and additional files.

## Checks

Checks are post-bundling validations that run after every bundle has been linked. They operate over the full set of bundles, so a single rule can flag issues that span multiple packages (e.g. duplicated files). Configuration is split across two scopes:

- **Top-level `checks`** - a sibling of `commonPackageSettings` and `packages`. Toggles each rule via `enabled` and holds any cross-package or default settings the rule needs. A rule cannot be disabled per package.
- **Per-package `checks`** - lives on each `PackageConfiguration`. Carries that package's contribution to (or override of) a rule's settings. Only rules that document per-package fields accept anything beyond `{}` here.

If `checks` is omitted, every rule is off.

```javascript
checks: {
    typeScriptIntegrity: { enabled: true },
    noDuplicatedFiles: { enabled: true },
    requiredFiles: { enabled: true, files: ['LICENSE'] },
    maximumBundleSize: { enabled: true, bytes: 500_000 },
    noUnusedBundleDependencies: { enabled: true },
    noDevelopmentDependencyImports: { enabled: true },
    uniqueTargetPaths: { enabled: true },
    noSideEffects: { enabled: true },
    noUnexposedExecutables: { enabled: true },
    nodeEngineCompatibility: { enabled: true }
}
```

### `nodeEngineCompatibility`

Validates the Node support declared by each generated package against its required dependency tree.

- **Top-level:** `enabled: boolean`.
- **Per-package:** `{}`.
- Packages without `engines.node` in their final generated manifest are skipped.
- The package's Node range must be a subset of every required direct, transitive, and peer dependency's range. Dependencies without `engines.node` impose no constraint, but their required dependencies are still checked.
- Development dependency edges, optional dependencies and peers, and dependencies fully removed by DCE are excluded. Declaration-only dependencies emitted in the manifest are included. A package reachable through a required path is checked even if it also has an optional path.
- Generated sibling packages use their generated manifests. External packages use locally resolved manifests, including nested and symlinked installations. Missing required packages, unreadable or malformed manifests, and invalid Node ranges fail the check.
- Historical engine arrays such as `["node >= 0.2.0"]` are supported. Their ranges are validated, and duplicate Node requirements are rejected.
- Checks use npm's prerelease-inclusive range semantics. No package code runs and no dependency installation or registry lookup occurs.

For example, a package advertising `>=22` fails when a required dependency declares `>=24`:

```text
Package "example" failed Node engine compatibility via example -> dependency@1.0.0: engines.node ">=22" is not a subset of ">=24"
```

Change the dependency or explicitly adjust the published support range. The check never rewrites engine requirements. It validates the currently installed tree and declared metadata, not future dependency resolutions or actual execution on every supported Node version. DCE exclusions apply to Packtory's generated artifacts; retained external packages keep their declared required dependency trees.

### `typeScriptIntegrity`

Validates module resolution and declarations in the packed artifact.

- **Top-level:** `enabled: boolean`, `declarations?: 'all' | 'exports-graph'`, `checkJs?: boolean`.
- **Per-package:** `{}`.
- If `declarations` is omitted, packtory checks every packaged declaration file. Use `exports-graph` to check only declaration files reachable from package export declarations.
- Set `checkJs: true` to check all packed JavaScript with non-strict Node.js compiler settings.
- Untyped bin-only packages do not need TypeScript declarations. Typed bin-only packages run declaration integrity checks without runtime package-resolution analysis.

### `noDuplicatedFiles`

Reports any source file that ends up in more than one bundle.

- **Top-level:** `enabled: boolean`, `allowList?: string[]` - files that may appear in any number of bundles unconditionally. Use this for files you intentionally distribute across every package (e.g. a shared `LICENSE` injected via `commonPackageSettings.additionalFiles`).
- **Per-package:** `allowList?: string[]` - files this package consents to share with other packages.

A duplicate is suppressed iff the file is in the top-level `allowList`, **or** every owning bundle's per-package `allowList` contains it. A package that does not list a file (and that file is not globally allow-listed) effectively vetoes any duplicate involving it.

```javascript
// Blanket allow - every bundle may ship the shared LICENSE
checks: { noDuplicatedFiles: { enabled: true, allowList: [path.join(projectFolder, 'LICENSE')] } }
```

```javascript
// Per-package consent - package-a and package-b agree to share util.ts; nobody else may
checks: { noDuplicatedFiles: { enabled: true } },
packages: [
    {
        name: 'package-a',
        roots: { main: { javaScript: 'a.js' } },
        checks: { noDuplicatedFiles: { allowList: ['util.ts'] } }
    },
    {
        name: 'package-b',
        roots: { main: { javaScript: 'b.js' } },
        checks: { noDuplicatedFiles: { allowList: ['util.ts'] } }
    }
]
```

### `requiredFiles`

Each bundle must contain every file in the effective list, matched on the bundle's `targetFilePath`.

- **Top-level:** `enabled: boolean`, `files?: string[]` - defaults applied to every package.
- **Per-package:** `files?: string[]` - extends the global list. The effective list is the deduplicated union of both.

```javascript
checks: { requiredFiles: { enabled: true, files: ['LICENSE', 'readme.md'] } }
```

### `maximumBundleSize`

Reports any bundle whose resources sum to more than the configured byte limit, measured as UTF-8 byte length.

- **Top-level:** `enabled: boolean`, `bytes?: number` - default threshold for every package.
- **Per-package:** `bytes?: number` - overrides the global default for that package.
- A bundle without any applicable threshold (no global default and no per-package value) is skipped.

```javascript
checks: { maximumBundleSize: { enabled: true, bytes: 500_000 } },
packages: [
    {
        name: 'image-resizer-command-line-interface',
        roots: { main: { javaScript: 'command-line-interface.js' } },
        checks: { maximumBundleSize: { bytes: 2_000_000 } }
    }
]
```

### `noUnusedBundleDependencies`

Reports declared `bundleDependencies` and `bundlePeerDependencies` whose imports were never substituted by the linker - i.e. no file in the bundle imports anything from the named package, so the declaration is dead config.

- **Top-level:** `enabled: boolean`.
- **Per-package:** `{}` only.

### `noDevelopmentDependencyImports`

Reports any external dependency reachable from a package's source that is declared only in `mainPackageManifest.devDependencies` and not in `dependencies` or `peerDependencies`. Catches dev-only dependencies that have leaked into runtime imports - a likely break for downstream consumers.

- **Top-level:** `enabled: boolean`.
- **Per-package:** `{}` only.
- The effective `mainPackageManifest` is resolved per package (per-package overrides `commonPackageSettings`) before the rule runs.

### `uniqueTargetPaths`

Reports any bundle where two resources resolve to the same `targetFilePath`. Typically arises when an `additionalFiles` entry's `targetFilePath` collides with the relative path of an already-resolved local file; without this rule the artifact writer silently overwrites one with the other.

- **Top-level:** `enabled: boolean`.
- **Per-package:** `{}` only.

### `noSideEffects`

Reports any source file in a bundle that has top-level side effects, preventing downstream consumers from tree-shaking it. Side effects are detected purely by static analysis of top-level statements - no `package.json sideEffects` field is consulted. Examples of impure top-level statements that this rule flags: top-level expression statements (`console.log(...)`, IIFEs, `Object.freeze(...)`), top-level `await`, decorated classes, classes with impure static initializers or static blocks, control-flow statements (`if`, `for`, `while`, `try`), and bare imports of asset files (`.css`, `.scss`, `.sass`, `.less`).

- **Top-level:** `enabled: boolean`, `allowList?: string[]` - files whose side effects are intentional and should not be flagged. Use this for legitimate setup modules (polyfills, ambient configuration, command line interface entry points).
- **Per-package:** `allowList?: string[]` - files this package consents to ship with side effects.

A side-effecting file is suppressed iff it appears in the top-level `allowList`, **or** in the per-package `allowList` for its bundle. An entry that matches no file with top-level side effects is reported as well, so stale entries fail the check: a top-level entry must match a side-effecting file in some bundle, a per-package entry one in its own bundle.

```javascript
checks: { noSideEffects: { enabled: true, allowList: ['/source/polyfill.ts'] } }
```

The error message names the file and the offending statement(s) by line and kind, so the location is actionable without further investigation. The rule is opt-in by default - many legitimate packages (command line interface executables, polyfill libraries) have side effects on purpose.

### `noUnexposedExecutables`

Reports any executable package file that is not exposed through the generated `bin` field. This catches accidental executable file modes in published artifacts.

- **Top-level:** `enabled: boolean`.
- **Per-package:** `{}` only.

## Dead-Code Elimination

`packtory` performs symbol-level reachability analysis across every bundled file and removes top-level declarations that nothing reaches. A declaration is reached if it is exported from a public root file, referenced by a top-level side-effect statement, or imported (or re-exported) by another packtory-managed bundle in the same publish run. Files with top-level side effects are preserved untouched.

### What gets removed

Within each bundle, the analyzer:

1. Extracts every top-level binding (functions, classes, variables, types, enums, namespaces, imports) from every code file.
2. Seeds reachability with: every binding exported from any public root file, plus every binding referenced by any impure top-level statement, plus every binding another bundle in the same publish run actually depends on. Once a sibling bundle depends on a public file, packtory keeps the whole public file live, not only the currently imported names.
3. Walks the symbol graph (TypeScript-compiler-backed reference resolution, so shadowing and import aliases resolve correctly) until no new reachable bindings are found.
4. Removes every top-level named declaration whose name is not in the reachable set. For combined `const a = 1, b = 2;` declarations, only the dead declarators are removed; the surviving ones stay in place.
5. Repairs import declarations in transformed files. Dead default, namespace, named, and aliased import bindings are removed. Runtime imports with no surviving specifiers become bare imports so module evaluation is preserved. Type-only imports with no surviving specifiers are removed, with `export {};` inserted when needed to preserve module status.
6. Prunes pure runtime code files that have no surviving behavior after dead code elimination and are no longer reached by surviving imports. Public roots, explicit resources, generated manifests, declarations, assets, side-effecting files, and files still needed for module evaluation are preserved.
7. Recomputes dependency metadata from the transformed and pruned code. External packages and sibling bundle dependencies that only appeared in removed code are no longer emitted into `dependencies`, `peerDependencies`, check inputs, or vendored package roots.

Files whose top-level statements are impure are left fully intact. The static side-effect classifier identifies impure top-level statements: expression statements (`console.log(...)`, IIFEs, `Object.freeze(...)`), top-level `await`, decorated classes, classes with impure static initializers or static blocks, control-flow statements (`if`, `for`, `while`, `try`), variable initializers that packtory's partial evaluator cannot evaluate without observable effects, and bare imports of asset extensions (`.css`, `.scss`, `.sass`, `.less`).

The evaluator also knows a few built-ins: `Symbol(description)`, spreading array literals and constant arrays that are only iterated, `new Set(array)`, `new Map(entryLiterals)`, `new WeakSet()`, `new WeakMap()`, `new TextEncoder()`, and `new TextDecoder()`. They count as free of side effects only when the name resolves to the global (no local, imported, or ambient declaration shadows it) and the bundle does not visibly replace them, for example through `globalThis.Symbol = ...`, `Object.defineProperty(Array.prototype, Symbol.iterator, ...)`, or `globalThis[name] = ...` with a `name` the evaluator can compute. A bundle that uses `eval`, the `Function` constructor, or a `with` statement trusts no built-ins. Writes the evaluator cannot resolve, and replacements made by other bundles or dependencies, are assumed not to happen.

### Package code

Calls into installed ESM packages are proven pure by interpreting the package source. packtory runs each package's module initialization once and evaluates a call against that state. The call counts as free of side effects when the evaluation produces a value and leaves no change another part of the program could observe. This relies on these assumptions:

- Package state at load time is what the package's own initialization produces. Code outside the bundle does not reconfigure packages, and host functions do not define global properties, the same trust packtory gives built-ins.
- Package state is still in that shape at a statement only when every earlier bundle statement that can reach the package evaluates cleanly.
- The global object is trusted while no bundle code writes a global property other than a built-in, and no load-time code reaches a package function that writes one or evaluates code.

A change left behind by an evaluation is accepted only as a one-time cache fill that nothing can observe before it happens:

- Entries added to a private collection, a non-exported `const` used only through `has` and `add`, inside `if (!collection.has(key))`.
- Members added to an object installed as the `prototype` of a function before anything read them. Presence tests such as `key in prototype` do not count as reads, and enumerations only count against enumerable members. The evaluation must also pass a guard like the one above.
- A module binding that is only assigned or compared with `===` and `!==`, set to an object the evaluation created.

These fills stay unobservable only while no code reads the filled prototypes directly: a `.prototype` read or a `"prototype"` string outside the guarding functions, in the package or in bundle code that reaches the package through its imports, turns them back into side effects. Prototypes of built-ins and constructors read from an object's `.constructor` are exempt. Code that runs during a construction is assumed not to read members before they are installed. Every other change, for example adding to a registry or writing a configuration object, keeps the call a side effect.

dead code elimination is conservative by design. Unknown top-level code is treated as effectful, unknown imports preserve the affected code or fail an integrity check, and resolver uncertainty is never used as a reason to remove code. More removal requires either a static proof in packtory's analysis or a `/*#__PURE__*/` annotation.

A reachable direct `eval(...)` call retains all module bindings and imported namespace exports because its source can reference names that never appear as identifiers. This also applies to parenthesized and potentially shadowed `eval` calls. Indirect calls such as `(0, eval)(...)` and `eval?.(...)` do not retain module bindings. Unreachable functions containing eval remain removable.

### Free side-effect features

The same static analysis also drives, regardless of any `checks` configuration:

1. **Auto-emitted `sideEffects` in the published `package.json`.** When every bundled code file is statically pure, the generated manifest emits `"sideEffects": false`. When some files are impure, the manifest emits `"sideEffects": ["./impure-file.js", ...]` listing only the offending paths, sorted alphabetically. When every file is impure, the field is omitted (the conservative default). A user-provided `sideEffects` in `additionalPackageManifestAttributes` always wins over the auto-emitted value.
2. **The `noSideEffects` check rule** - opt-in CI enforcement that a package is tree-shakable.

### Dead Code Elimination Configuration

```javascript
{
    name: 'package',
    roots: { main: { javaScript: 'index.js' } },
    deadCodeElimination: { enabled: true } // default; set to false to disable transformations
}
```

`deadCodeElimination` may also live in `commonPackageSettings` to apply to every package; per-package values override the common setting. When `enabled: false`, the analyzer still runs (so the auto-emitted `sideEffects` and the `noSideEffects` rule keep working), but no declarations are removed from the package's source files.

Use `packtory inspect side-effects <package>` to see the generated `sideEffects` decision and the runtime files, lines, and analyzer reasons that prevented `"sideEffects": false`.

### Source maps

When a `.map` file is paired with a code or declaration file rewritten by the linker or transformed by dead code elimination, packtory recomposes the source map so the published map still points back to the original sources at the new line and column numbers. Linker import rewrites are applied before dead code elimination transforms. If dead code elimination prunes the paired code file, the paired map is pruned with it. If no `.map` is shipped (because `includeSourceMapFiles` is off, or the toolchain never emitted one), there is nothing to do and recomposition is a no-op. Empty and malformed source maps are passed through unchanged.

## Example Use-Cases

### 1. Creating command line interface Tools

Suppose you have a project with a utility library (`image-resizer-lib`) and a corresponding command line interface tool (`image-resizer-command-line-interface`) with bin roots. `packtory` simplifies the bundling and publishing of these packages while ensuring clean and minimal npm packages.

```javascript
// packtory.config.js
export const configuration = {
    registrySettings: {
        authentication: { type: 'bearer-token', token: process.env.NPM_TOKEN }
    },
    commonPackageSettings: {
        sourcesFolder: path.join(process.cwd(), 'dist/'),
        mainPackageManifest: fs.readFileSynchronous('./package.json', { encoding: 'utf8' }),
        publishSettings: { access: 'public' }
    },
    packages: [
        {
            name: 'image-resizer-lib',
            roots: { main: { javaScript: 'lib.js' } }
        },
        {
            name: 'image-resizer-command-line-interface',
            roots: { main: { javaScript: 'command-line-interface.js' } },
            bundleDependencies: [ 'image-resizer-lib' ]
        }
    ]
};
```

### 2. Managing Complex Dependencies

Consider a scenario where you have an ecosystem of packages like `awesome-logger`, `awesome-logger-adapter`, and `awesome-logger-adapter-awesome-target`. `packtory` simplifies the bundling and publishing process, automatically managing dependencies between these packages.

```javascript
// packtory.config.js
export const configuration = {
    registrySettings: {
        authentication: { type: 'bearer-token', token: process.env.NPM_TOKEN }
    },
    commonPackageSettings: {
        sourcesFolder: path.join(process.cwd(), 'source/'),
        mainPackageManifest: fs.readFileSynchronous('./package.json', { encoding: 'utf8' }),
        publishSettings: { access: 'public' }
    },
    packages: [
        {
            name: 'awesome-logger',
            roots: { main: { javaScript: 'index.js' } }
        },
        {
            name: 'awesome-logger-adapter',
            roots: { main: { javaScript: 'adapter.js' } },
            bundleDependencies: [ 'awesome-logger' ]
        },
        {
            name: 'awesome-logger-adapter-awesome-target',
            roots: { main: { javaScript: 'target.js' } },
            bundleDependencies: [ 'awesome-logger', 'awesome-logger-adapter' ]
        }
    ]
};
```

### Auth examples

Use a bearer token:

```javascript
registrySettings: {
    authentication: { type: 'bearer-token', token: process.env.NPM_TOKEN }
}
```

Use explicit basic auth for registries such as Azure Artifacts or Artifactory:

```javascript
registrySettings: {
    registryAddress: 'https://registry.example.test/',
    authentication: { type: 'basic', username: process.env.NPM_USERNAME, password: process.env.NPM_PASSWORD }
}
```

Use npm trusted publishing / OIDC on npmjs.org:

```javascript
registrySettings: {
    authentication: {
        publish: { type: 'npm-open-identity-connect', provider: 'automatic' },
        metadata: 'automatic'
    }
}
```

If the registry challenges a publish with a one-time password, the command line interface prompts interactively when running in a terminal. Non-interactive runs should use a token or OIDC flow that does not require a live one-time-password entry.

Use metadata auto mode:

```javascript
registrySettings: {
    authentication: {
        publish: { type: 'bearer-token', token: process.env.NPM_TOKEN },
        metadata: 'automatic'
    }
}
```

`metadata: 'automatic'` means:

- Try metadata requests without authentication first.
- If the registry responds with an authentication challenge such as `401` or `403`, retry using the publish auth.
- Keep in mind that `404` can be ambiguous on some registries because it may mean either "not found" or "not visible without auth".

### Publish settings examples

Set a uniform default for every package in `commonPackageSettings`:

```javascript
commonPackageSettings: {
    sourcesFolder: path.join(process.cwd(), 'dist/'),
    mainPackageManifest: fs.readFileSynchronous('./package.json', { encoding: 'utf8' }),
    publishSettings: { access: 'public' }
}
```

Override per package - e.g. a monorepo where the public command line interface lives next to a restricted internal helper:

```javascript
commonPackageSettings: {
    sourcesFolder: path.join(process.cwd(), 'dist/'),
    mainPackageManifest: fs.readFileSynchronous('./package.json', { encoding: 'utf8' }),
    publishSettings: { access: 'public' }
},
packages: [
    {
        name: 'image-resizer-command-line-interface',
        roots: { main: { javaScript: 'command-line-interface.js' } }
    },
    {
        name: '@my-org/image-resizer-internal',
        roots: { main: { javaScript: 'internal.js' } },
        publishSettings: { access: 'restricted' }
    }
]
```

### Security & Trust

packtory ships several supply-chain trust features by default and adds opt-in npm provenance attestations on top. First-class GitHub Actions support is built in, with GitLab CI and pre-built sigstore bundles for other environments. See [Supply Chain](./documentation/supply-chain.md) for the full story - what's protecting you out of the box, how to enable provenance, the configurable opt-outs, and what every packtory publish actually produces.

These examples demonstrate how `packtory` adapts to different project structures and facilitates the efficient bundling and publishing of packages with varying dependencies.

## Development

Use Node.js 26 to install development dependencies and run linting. Consumer engine requirements remain `^24.15.0 || ^26.0.0`, with compile, test, and publish dry-run checks on both supported runtimes.

Run the full mutation suite with `npx just test-mutation`.
