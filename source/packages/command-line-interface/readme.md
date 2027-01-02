# @packtory/cli

**Command-Line Interface for packtory**

This package provides a command-line interface (command line interface) for the packtory tool, simplifying the process of bundling and publishing npm packages. It allows you to execute common tasks easily through the command line.

**Installation:**

```bash
npm install -D @packtory/cli
```

**Usage:**

```bash
packtory <command> [options]
```

**Commands:**

- **preview:** Runs a fresh dry-run build with report collection enabled and shows a human-oriented preview of the emitted package contents, file statuses, and changed-file diffs.
- **tree:** Builds locally and prints one configured package's artifact tree without reading the registry or writing an artifact.
- **inspect files:** Lists retained files and their source discovery chains for one configured package.
- **inspect symbols &lt;package&gt;:** Explains why top-level bindings are kept or removed.
- **inspect changes &lt;package&gt;:** Compares one package with its latest published tarball.
- **inspect dependencies:** Builds locally and prints why one configured package emits final `dependencies` and `peerDependencies`.
- **inspect side-effects:** Builds locally and prints why one configured package emits, lists, or omits `package.json` `sideEffects`.
- **release-diff:** Runs the same dry-run build as `preview` and shows, per package, the changes between the latest version currently published on the configured registry and the bundle the next run would publish.
- **changelog:** Builds the next release plan, attributes merged GitHub pull requests to changed packages, and prints grouped Markdown changelog output.
- **configuration inspect:** Validates `packtory.config.js` and prints a compact package-shape summary without building packages.
- **release:** Publishes changed packages, creates package tags, and creates GitHub releases through the GitHub API.
- **release-pull-request:** Maintains, validates, and authorizes a reviewed release PR flow for generated changelog releases.
- **publish:** Bundles and publishes npm packages based on the configuration in `packtory.config.js`.
- **pack:** Builds one configured package as a zip archive, tarball, or expanded folder, or builds all configured packages into a folder tree. Intended for ad-hoc artifact use cases such as AWS Lambda deployments, container builds, or local inspection. `pack` never talks to a registry.

**Options:**

- **--no-dry-run:** Disables dry-run mode (enabled by default), allowing actual publishing. The command line interface fails fast with a single config error when `registrySettings.authentication` is missing in this mode; dry-run, `preview`, `release-diff` and `pack` work without `authentication` against any registry that allows anonymous metadata reads.
- **--trace:** Prints stack traces for unexpected errors and package-level partial failures. This is a root-level diagnostic flag, so place it before the command, for example `packtory --trace publish`.
- **preview --package &lt;name&gt;:** Shows one package’s source and output trees, static export names, dependency changes, and file diffs. Other workspace failures remain visible.
- **preview --all-files:** Includes unchanged entries. The default terminal view lists compact package summaries.
- **preview --open:** Generates the same fresh preview report as `packtory preview`, writes a temporary HTML file, and opens it with the platform opener.
- **tree &lt;package&gt;:** Selects which package from the configuration to inspect. The output includes package-relative paths, file kind, byte size, status, and artifact badges.
- **inspect dependencies &lt;package&gt;:** Selects which package from the configuration to inspect. The output groups final manifest dependencies by `dependencies`, `peerDependencies`, and unresolved version state, then lists source import specifiers and emitted import specifiers for each dependency.
- **inspect side-effects &lt;package&gt;:** Selects which package from the configuration to inspect. The output shows the generated `sideEffects` decision and every impure runtime file with line-level side effect reasons.
- **publish --report-json:** Writes `packtory-report.json`, the machine-readable `BuildReport`.
- **publish --report-html:** Writes `packtory-report.html`, the rich HTML report used by `packtory preview --open`.
- **publish --stage:** Uses npm staged publishing instead of a direct publish. Successful runs print the npm `stageIdentifier` per package. Approval still happens later via `npm stage approve <stage-id>` or npmjs.com. Stage mode is npm-only, and the package must already exist on npm.
- **publish:** Before publishing changed packages, verifies the exact target version and smoke-imports generated public runtime exports from a temporary package install layout. Executable targets are checked for presence but are not executed.
- **configuration inspect:** Loads `packtory.config.js`, validates Packtory and command line interface-only settings, then prints package count, package names, resolved `sourcesFolder`, roots, and bundled package dependencies.
- **release --publish --tag --push --github-release --no-dry-run:** Publishes changed packages, creates package tags, and creates GitHub releases through the GitHub API. `--push` is accepted for compatibility with existing workflows because tags are created remotely.
- **release-pull-request maintain --no-dry-run:** Writes configured changelogs, creates a GitHub-signed commit on the configured release branch, and creates or updates the release PR.
- **release-pull-request validate:** Validates the current GitHub `pull_request` or `merge_group` event against the release PR policy.
- **release-pull-request authorize-publish:** Writes `should_publish` and publish target outputs for a workflow that should publish only after a valid release PR merge.
- **release-pull-request authorize-publish --release-pull-request &lt;number&gt;:** Authorizes a manual retry from a merged release PR.
- **pack &lt;package&gt; --format &lt;zip|tar|folder&gt; --out &lt;path&gt;:** Selects which package from the configuration to build and where to write it. `--format` and `--out` are required.
- **pack --all --format folder --out &lt;path&gt;:** Builds every configured package into package-named child folders below `--out`. Scoped packages use npm-style nested folders such as `@scope/package`.
- **pack --version &lt;version&gt;:** Stamps the produced manifest with the given version. Defaults to `0.0.0` when omitted, since `pack` is decoupled from the registry-driven automatic versioning used by `publish`.
- **pack --vendor-dependencies:** Resolves every external (and bundle) dependency from the local `node_modules` and materializes them next to the package files inside the artifact. Use this for self-contained deployments where the runtime cannot run `npm install` (e.g. AWS Lambda zips). Without the flag, dependencies are recorded in the generated `package.json` only.

**Preview behavior:**

![packtory preview showing per-package file trees and change chips for a 5-package monorepo](../../../documentation/preview-example.gif)

- Preview compares discovered workspace inputs with generated package output. Use `release-diff` to compare releases. Export names are inspected statically; unresolved exports are labelled unknown.
- The browser report provides package navigation and paired source/output trees.
- `packtory preview` always performs a fresh dry-run build. It does not reuse prior report files.
- Previewable runs are shown through `$PAGER` when possible, otherwise `less -R`, otherwise standard output.
- Failure-only runs skip the pager. Every failed run prints its failure reasons directly to standard output, including after the pager closes or `--open` opens the report.
- The terminal preview always carries a visible dry-run label.
- `packtory preview` exits with code `0` on a clean run and `1` on config errors, check failures, or partial failures.
- `packtory preview --open` still exits successfully if report generation worked but opening the file failed; in that case it prints the temporary file path.

**Tree behavior:**

- `packtory tree <package>` validates the local config, resolves and links all configured packages, runs checks, stamps the selected package with version `0.0.0`, and prints that package's artifact tree.
- It uses the same publish layout for the selected package, including rewritten imports and generated dependency metadata, but it does not vendor sibling or external dependencies.
- It never reads registry metadata, publishes, writes archives, writes folders, opens HTML, or uses a pager.
- An unknown `<package>` argument is reported as `package-not-found`.
- `packtory tree` exits with code `0` on a clean run and `1` on config errors, check failures, package failures, or an unknown package.

**File inspect behavior:**

- `packtory inspect files <package>` resolves and links locally, runs dead-code elimination, and lists the selected package's retained resources.
- Each file shows one shortest discovery chain from a configured runtime or declaration root, or an explicitly included additional file. Source maps and declaration companions are labeled separately from imports.
- Chains use local dependencies after linking and before dead-code elimination. They explain discovery, not symbol retention; a chain can include an intermediate file later removed from the package.
- Equal-length chains are chosen deterministically by package path. Missing provenance is printed as `Discovery chain unavailable`.
- Unlike `tree`, this is a resource explanation rather than a complete artifact listing. Build-generated manifests and SBOMs outside the analyzed resource set are omitted. Generated-manifest references within that set are labeled explicitly.
- Use `inspect dependencies` for sibling substitutions and external dependencies. This command does not access the registry.
- Exit codes are `0` on success and `1` on configuration errors, package failures, or an unknown package. `--trace` includes error stack traces.

Example chain for a retained helper:

```text
./helper.js (source/helper.js)
  root: ./index.js
  import: ./helper.js
```

**Symbol inspect behavior:**

- `packtory inspect symbols <package>` reports named top-level bindings in linked runtime and declaration sources, including bindings from files removed by dead-code elimination.
- Each binding shows its original package path, line, syntax kind, kept or removed decision, and one recorded retention chain. Chains start at entry exports, impure statements, or sibling-package consumers and follow identifier references.
- Removed bindings are unreachable from the analyzer's seeds. With dead-code elimination disabled, bindings are retained and labeled `dead-code-elimination-disabled`, including unreachable bindings.
- Locations refer to linked source before elimination. Nested locals and anonymous declarations are outside the top-level binding inventory. These are analyzer decisions, not general JavaScript purity proofs.
- This command resolves the workspace locally without reading registry metadata, publishing, writing artifacts, or running package checks. Exit codes are `0` on success and `1` on configuration errors, package failures, or an unknown package. `--trace` includes error stacks.

**Changes inspect behavior:**

- `packtory inspect changes <package>` compares the selected package with its latest published tarball using the same pipeline as `release-diff`. `--files-only` omits text hunks.
- The workspace is built in dry-run mode to preserve sibling version and dependency decisions; only the selected package's diff is rendered. Workspace failures remain visible and return exit code `1`.
- Added, removed, modified, unchanged, and first-publish behavior matches `release-diff`, including executable mode changes and binary annotations. Output uses the pager when available.
- Registry reads are required. The command never publishes or writes to the registry. Unknown packages are rejected before registry access; invalid configuration follows the existing release-diff diagnostics.

**Dependency inspect behavior:**

- `packtory inspect dependencies <package>` validates the local config, resolves and links all configured packages, and prints why the selected package emits each final manifest dependency.
- It reports external dependencies, bundled package dependencies, and bundled peer dependencies after import rewriting and dead-code elimination.
- It does not read registry metadata, publish, write artifacts, run package checks, open HTML, or use a pager.
- Dependency versions are read from the configured root `package.json` for external dependencies. Missing or invalid versions are printed instead of failing the command.
- Bundled package dependencies are shown with version `0.0.0`, matching local dry-run package inspection.
- An unknown `<package>` argument is reported as `package-not-found`.
- `packtory inspect dependencies` exits with code `0` on a clean run and `1` on config errors, package failures, or an unknown package.

**Side effects inspect behavior:**

- `packtory inspect side-effects <package>` validates the local config, resolves and links all configured packages, and prints why the selected package's generated manifest would emit `"sideEffects": false`, emit a file list, or omit the field.
- It reports the analyzer's generated decision even when `additionalPackageManifestAttributes.sideEffects` overrides the generated value.
- Runtime side effects are shown by package path, repository-relative source path, line number, and analyzer reason.
- It does not read registry metadata, publish, write artifacts, run package checks, open HTML, or use a pager.
- An unknown `<package>` argument is reported as `package-not-found`.
- `packtory inspect side-effects` exits with code `0` on a clean run and `1` on config errors, package failures, or an unknown package.

**Release-diff behavior:**

![packtory release-diff showing per-file hunks between the published latest and the next bundle](../../../documentation/release-diff-example.gif)

- `packtory release-diff` runs the same fresh dry-run build as `preview`, then for each package fetches the tarball of the version currently tagged `latest` on the configured registry and computes the set of file changes between that tarball and the bundle the next run would publish.
- For each package, files are grouped as **Added**, **Removed**, or **Modified**, rendered as a directory tree. Modified files include line-level hunks for textual content (code files, `package.json`, JSON, Markdown, YAML, source maps, and common no-extension license files); other modifications render as `(binary, no text diff)` or as a mode-only change (executable bit flip).
- `release-diff --files-only` keeps the package and changed-file tree, including sizes, binary annotations, and mode changes, but omits line-level text hunks.
- Packages that have never been published are rendered with a `[first publish]` chip and every bundled file in the **Added** group.
- Packages whose new build is byte-equal to the published version are rendered as a single dim `no changes` line.
- A package that fails earlier in the dry-run build appears in the document `Issues` section rather than as a per-package diff entry.
- A package whose selected target version already exists with different artifacts, exists without being tagged `latest`, or fails generated runtime export smoke checks appears in `Issues` before publish can start.
- Previewable runs are shown through `$PAGER` when possible, otherwise `less -R`, otherwise standard output. Every failed run prints its failure reasons directly to standard output, also after the pager closes.
- `packtory release-diff` exits with code `0` on a clean run and `1` on config errors, check failures, or partial failures.
- `release-diff` is read-only: it never publishes and never writes to the registry. It is currently terminal-only; an HTML/`--open` variant and an `--against <version>` selector are not part of this release.

**Changelog behavior:**

- `packtory changelog` computes the same release plan used by Packtory's release planning API and skips unchanged packages.
- Without `changelog.outputs`, it prints one grouped Markdown changelog for packages that would publish a changed artifact.
- `changelog.outputs` can write a grouped repository file with `{ kind: 'repository-file', path }`, write package-specific files below each changed package's effective `sourcesFolder` with `{ kind: 'package-file', path }`, write package-specific files to explicit repository-relative paths with `{ kind: 'package-file', paths }`, and print grouped release-body Markdown with `{ kind: 'github-release' }`.
- `changelog.pullRequestLog` passes changelog behavior into `@pr-log/core`, including `validLabels`, `ignoredLabels`, `versionBumps`, `dateFormat`, `collapseRules` with chain, highest-version, and same-title modes, label lookup interval, and rate-limit retry count. `changelog.targetScopedLabelPattern` customizes package-specific labels and must contain `{targetName}` and `{label}`.
- Set `changelog.pullRequestLog.collapseDependencyUpgrades` to `true` to combine version chains, keep the highest target version across repeated dependency upgrades, and group repeated maintenance titles on the `upgrade` label. Custom collapse rules run first. The default is `false`.
- `changelog.packageTagFormat` customizes package tag lookup for changelog base refs. `changelog.explicitBaseReference` uses one fixed base ref instead.
- Pull requests are attributed by comparing GitHub changed files against each package's attributed source files. Changelog files named `CHANGELOG.md` and configured generated changelog output paths are ignored as attribution inputs.
- JavaScript files are attributed through referenced source maps when they have a `sourceMappingURL`. Without that reference, the JavaScript file itself is attributed.
- The GitHub repository is read from the root `package.json` `repository` field.
- GitHub API requests use `GH_TOKEN` when set, otherwise `GITHUB_TOKEN`.
- Pager output is shown through `$PAGER` when possible, otherwise `less -R`, otherwise standard output.
- Generated changelog files are not automatically added to package artifacts. Use `additionalFiles` when a package artifact should include a changelog.
- `packtory changelog` exits with code `0` on a clean run and `1` on config, release-plan, Git, GitHub, or changelog generation failures. Partial release-plan failures still render succeeded changed packages when changelog generation succeeds.
- `changelog` never commits, tags, creates releases, creates deployments, writes registry data, or publishes packages.

**Config inspect behavior:**

- `packtory configuration inspect` validates the same configuration file used by other command line interface commands, including `releasePullRequest` settings.
- Packages with implicit exports get migration guidance for declaring `publicEntries` with explicit specifiers.
- A valid run prints a compact summary of package names, resolved `sourcesFolder`, roots, `bundleDependencies`, and `bundlePeerDependencies`.
- It never builds packages, reads registry metadata, writes files, or publishes packages.
- `packtory configuration inspect` exits with code `0` on valid config and `1` on validation issues.

**Release behavior:**

- `packtory release` prints the release plan when no release action flag is provided.
- `packtory release --publish --tag --push --github-release --no-dry-run` publishes changed packages, creates annotated package tags, and creates missing GitHub releases.
- `release` reads `GH_TOKEN` when set, otherwise `GITHUB_TOKEN`, and creates tags and GitHub releases through the GitHub API.
- `release` does not commit changelog files or run local Git tag and push commands.
- `--github-release` requires `--tag --push`, and any release write requires `--no-dry-run`.

**Release PR behavior:**

- `release-pull-request maintain --no-dry-run` prepares changelog updates with the shared release planning logic, creates a GitHub-signed commit on `releasePullRequest.branch` with the GitHub API, creates or updates the release PR, and replaces its labels with `releasePullRequest.label`.
- Release PR commits are authored through the GitHub credential from `GH_TOKEN` or `GITHUB_TOKEN`, so GitHub can mark them verified when the credential supports signed API commits. This allows release PRs to merge into branches that require signed commits without local Git signing setup.
- If release planning produces no changelog content, `maintain` closes the open release PR for that branch and deletes the remote release branch. A missing remote release branch is already clean and does not fail maintenance.
- Release PR settings live in top-level `releasePullRequest`. Defaults are `branch: 'release/packtory'`, `label: 'release'`, `title: 'Prepare release'`, `commitSubject: 'Release packages'`, `defaultBranch: 'main'`, and `automationAuthor: 'github-actions[bot]'`.
- The release PR policy derives allowed files from `changelog.outputs`. Repository and package changelog files are allowed. GitHub Release outputs are ignored because they do not write repository files.
- `release-pull-request validate` accepts normal PRs without a release label. Release-labeled PRs must match the configured branch, title, author, commit subject, base head, and allowed files. Merge groups must not batch release PRs with other PRs.
- `release-pull-request authorize-publish` writes GitHub step outputs when `$GITHUB_OUTPUT` exists, otherwise it prints them. Normal commits get `should_publish=false`. A merged valid release PR gets `should_publish=true`, `publish_commit_sha`, `release_commit_sha`, and `release_pull_request_number`.
- Set `releasePullRequest.githubActionsContinuousIntegration` only for the GitHub Actions `GITHUB_TOKEN` workaround. With `trigger: 'workflow-dispatch'`, `workflowFile`, and `requiredStatusContexts`, `maintain` cancels stale dispatched runs, dispatches fresh CI for the release branch, waits for that release commit run, and mirrors the configured job names as commit statuses. If a required job does not succeed, `maintain` prints each failed job with its conclusion and link, and exits with code `1`.
- Dispatched validation runs on `releasePullRequest.branch` skip release PR maintenance to avoid recursive release PR updates.
- Leave `githubActionsContinuousIntegration` unset when the release branch update already triggers normal CI, such as with a GitHub App token, PAT, human update, external automation, or non-GitHub CI.

**Pack behavior:**

- `packtory pack` runs the same validate → resolve → link → checks pipeline as the other commands, then emits package bundles to the path given by `--out`. It never reads from or writes to the configured registry.
- `packtory pack <package>` emits one package. `packtory pack --all --format folder` emits every configured package into child folders under `--out`.
- Batch folder layout follows npm package names: `package-a` writes to `<out>/package-a`, and `@scope/package-a` writes to `<out>/@scope/package-a`.
- The batch output root may already exist when it is a directory. Each package child folder must not already exist.
- Format choices:
    - `zip`: single-file zip archive. The format AWS Lambda accepts directly. Uses static metadata (1980-01-01 entries, deterministic ordering) so byte-identical inputs yield byte-identical archives.
    - `tar`: single-file gzipped tarball, the same shape `publish` would upload, but written to disk instead of the registry.
    - `folder`: expanded directory; `--out` is treated as the directory path. Useful for inspecting the artifact, for `docker build` contexts, or for piping the contents through another tool.
- `--vendor-dependencies` walks the local `node_modules` (resolving symlinks with `fs.realpath`, so npm, yarn-classic, and pnpm layouts all work) and copies every transitive runtime dependency into `node_modules/` inside the artifact. Files are streamed by path rather than read into memory, so binary assets and executables survive intact. Anything declared in `bundleDependencies` is materialized the same way without import-path rewriting, so cross-package imports keep their original form.
- Strict peer-dependency check: when `--vendor-dependencies` is set, every `peerDependency` declared by a vendored package must be satisfied by another vendored package (or by the target package itself). An unsatisfied peer is reported as `peer-dependencies-unsatisfied` and pack exits with code 1.
- Without `--vendor-dependencies`, packages that declare `bundleDependencies` are rejected with `bundle-dependencies-unsupported`. The flag is the only path that knows how to put a sibling package inside the artifact.
- An unknown `<package>` argument is reported as `package-not-found`.

**Preview vs release-diff:**

- **What question does each answer?** `preview` answers _"what would the next publish actually bundle, and what did packtory's linker and dead code elimination change about my source on the way?"_. `release-diff` answers _"what's in this release that wasn't in the previously published one?"_.
- **What is each comparing?** Both run the same fresh dry-run build. `preview` diffs **source on disk** against the **artifacts processed by the linker and dead code elimination**. `release-diff` diffs the **latest tarball on the registry** against the **bundle that next run would publish**.
- A careful release flow runs both: `preview` to validate that the bundle is what you intended to build, `release-diff` to validate that the change set against the last release is what you intended to ship.

**Report outputs:**

- `--report-json` keeps the durable structured `BuildReport` contract.
- `--report-html` and `preview --open` render the same human-facing HTML document.
- The HTML report can still be written for failing runs when report data is available.

**Configuration:**

Create a `packtory.config.js` file in your project to define the configuration. Refer to the [full documentation](../../../readme.md) for detailed configuration options.
Your root `package.json` must declare `"type": "module"`.

**One-time-password support:**

- If the registry challenges a publish with a one-time password, the command line interface prompts for it when running in an interactive terminal.
- The prompt times out after 90 seconds.
- Non-interactive runs cannot answer a one-time-password challenge. For CI, prefer an auth method that does not require live one-time-password entry, such as npm trusted publishing / OIDC or a suitable registry token setup.
- npm staged publishing (`publish --stage`) can use the same write auth as a normal publish, including npm OIDC/trusted publishing. Approving or rejecting a staged package still happens outside packtory.
- Automatic versioning in npm stage mode also inspects pending staged versions. If publish auth uses npm OIDC/trusted publishing, configure token-based metadata auth too so packtory can perform that lookup.

**Publish settings:**

Every package needs a `publishSettings` value, either set in `commonPackageSettings` as a default or on each package entry directly. If neither is set, the command line interface exits with `publishSettings must be set in commonPackageSettings or in every package`. See the [main configuration docs](../../../readme.md) for the full shape and the access ↔ provenance constraint.

For the full list of publish-time errors and remediation, see [Supply Chain → command line interface error reference](../../../documentation/supply-chain.md#command-line-interface-error-reference).
