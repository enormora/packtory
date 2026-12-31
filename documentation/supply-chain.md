# Supply Chain

packtory's supply-chain trust features harden the path between the
source you build and the tarball your consumers install. This document
is the single canonical reference for those features: what's protecting
you out of the box, what you can opt in to, the configuration surface,
the publish-time errors and how to fix them, and the artifacts every
publish actually produces.

## Overview

packtory protects the **build → publish** segment of the supply chain.
The threat model is an attacker who tries to slip a tampered or
misattributed artifact into the registry , by abusing CI access,
hijacking a maintainer account, mutating a dependency mid-flight, or
sneaking lifecycle scripts into the published manifest. packtory's
defaults raise the cost of those attacks; the opt-in features
(provenance, repository coherence) add cryptographic and structural
guarantees on top.

### Out of scope

- **Malicious source code in your own repo.** Provenance signs _what
    was built_, not _that the source was clean_ , an attacker who
    compromises your repository (xz-utils-style) gets a packtory-signed
    attestation for their payload. Code review is the defense.
- **A compromised build machine.** If the machine running
    `packtory publish` is compromised, the publish is too. Hardening the
    CI runner is your job, not packtory's.
- **Typosquatting and dependency confusion.** packtory does not check
    name similarity or registry precedence; those are registry-side
    concerns.

### Comparison

| Feature                                                     | Defends against                                          | Default | Configure                                           |
| ----------------------------------------------------------- | -------------------------------------------------------- | ------- | --------------------------------------------------- |
| [Provenance](#provenance-attestations)                      | Account compromise, package misattribution               | off     | `publishSettings.provenance: { type: 'automatic' }` |
| [Tarball origin pinning](#tarball-origin-pinning)           | Credential exfiltration via a tampered registry response | on      | always on; not configurable                         |
| [Tarball digest verification](#tarball-digest-verification) | Tampered latest-version tarballs after metadata lookup   | on      | always on; not configurable                         |

## Quickstart

The typical configuration for a public package with provenance:

```javascript
publishSettings: {
    access: 'public',
    provenance: { type: 'automatic' }
}
```

On GitHub Actions, the workflow needs `id-token: write` , see
[Provenance attestations](#provenance-attestations) for the workflow
snippet, GitLab CI variant, and other CIs.

## Provenance attestations

**Threat:** an attacker with publish credentials uploads a tarball that
was never built from your source repository, or a registry account
compromise lets someone misattribute a package to you.
**Default:** off. Enable explicitly via `publishSettings.provenance`.

[npm provenance](https://docs.npmjs.com/generating-provenance-statements)
binds the published tarball to the source commit and CI run that
produced it. packtory drives the underlying
[sigstore](https://docs.sigstore.dev/) flow: the build environment
signs an in-toto v1 statement carrying the
[SLSA Provenance v1](https://slsa.dev/spec/v1.0/provenance) predicate,
the signature is recorded in the
[Rekor transparency log](https://docs.sigstore.dev/logging/overview/),
and the resulting bundle is uploaded with the tarball so the registry
exposes it on the package page.

### The `access: 'public'` precondition

`provenance` is only valid when `access: 'public'`. The discriminated
union in `publishSettings` enforces this at config-validation time ,
combining `access: 'restricted'` with a `provenance` field is rejected
before any network call. The reasoning is registry-side: npmjs.org only
publishes provenance attestations for public packages.

### Auto vs file mode

```javascript
publishSettings: {
    access: 'public',
    provenance: { type: 'automatic' }
}
```

`type: 'automatic'` lets `libnpmpublish` detect the CI environment and
generate the attestation in-process. Currently supported natively:
**GitHub Actions** and **GitLab CI**.

```javascript
publishSettings: {
    access: 'public',
    provenance: {
        type: 'file',
        path: './build/my-package.sigstore'
    }
}
```

`type: 'file'` consumes a pre-generated sigstore bundle. Use this for
any CI not natively supported by `auto` mode (CircleCI, Jenkins,
BuildKite, self-hosted setups). The bundle must have been signed
against the exact tarball packtory builds; mismatches are rejected with
a clear error before publish.

### GitHub Actions

Grant `id-token: write` on the workflow job that runs
`packtory publish`:

```yaml
jobs:
    publish:
        runs-on: ubuntu-latest
        permissions:
            id-token: write
            contents: read
        steps:
            - uses: actions/checkout@v4
            - uses: actions/setup-node@v4
              with:
                  node-version: 24
            - run: npm ci
            - run: npx packtory publish --no-dry-run
```

### GitLab CI

Declare an
[`id_tokens`](https://docs.gitlab.com/ee/ci/secrets/id_token_authentication.html)
entry with audience `sigstore` exposed as `SIGSTORE_ID_TOKEN`:

```yaml
publish:
    image: node:24
    id_tokens:
        SIGSTORE_ID_TOKEN:
            aud: sigstore
    script:
        - npm ci
        - npx packtory publish --no-dry-run
```

### Other CIs (file mode)

Generate a sigstore bundle with the attestation tooling of your choice
(for example,
[`actions/attest-build-provenance`](https://github.com/actions/attest-build-provenance)
in a federated GHA job, or `cosign`/`sigstore-js` in a script) and
point packtory at the resulting file via `provenance.path`. The bundle
must be signed against the tarball packtory builds , re-generate it
from the same source tree the publish runs against.

### Verifying as a consumer

Inspect the published metadata with:

```bash
npm view <pkg> --json
```

The `dist.attestations` field exposes the provenance bundle URL and
predicate type for any version published with provenance.

## Tarball origin pinning

**Threat:** an attacker who controls the registry response (registry
compromise, MITM through a hostile corporate proxy, a poisoned mirror)
returns a crafted `dist.tarball` URL on an origin they own. Packtory's
auto-versioning flow downloads the latest published tarball to compare
it against the new build, and the request carries the configured npm
credentials. Without an origin check the bearer or basic auth would be
sent to the attacker.
**Default:** on. Not configurable.

Before downloading a tarball, packtory parses the URL returned by the
registry and rejects the publish if its origin does not match the origin
of the configured registry (or `https://registry.npmjs.org` when none is
set). The protocol and port are part of the comparison, so an `https` to
`http` downgrade or a port change is rejected. The error names both
origins so the mismatch is immediately diagnosable.

The same origin check applies to every HTTP redirect before another request is
sent. Redirects within the registry origin are supported, including relative
locations. Cross-origin redirects, protocol downgrades, port changes, missing
redirect locations, and chains longer than 20 redirects fail the download.

Tarball downloads use the platform `fetch` implementation with the configured
metadata authentication strategy. Anonymous access and automatic fallback to
configured bearer or basic authentication remain supported. A 30-second deadline
covers the request, redirects, authentication fallback, and response body.

The download limit is 256 MiB. A larger declared `Content-Length` is rejected
before reading the body; streamed bytes are also counted and the body is
cancelled as soon as it exceeds the limit. Missing or understated length headers
cannot bypass the limit.

## Registry request protection

Metadata, staged-version listings, and publishing reject HTTP redirects outside
the configured registry origin before opening another connection. This includes
protocol downgrades and port changes. Same-origin redirects remain supported.
These requests retain npm's retry behavior and use the proxy environment variables,
including `NO_PROXY`. Each registry request has a five-minute deadline, including
npm retries and response reading.
Successful metadata and staged-version listing responses are limited to 32 MiB of decompressed
bytes, even without a length header.

## Tarball digest verification

**Threat:** an attacker or broken registry serves tarball bytes that do
not match the digest metadata returned for a package version. Packtory
uses registry tarballs for automatic version comparison, exact target
version preflight, release planning, release analysis, and
`release-diff`, so bad bytes could otherwise corrupt those decisions.
**Default:** on. Not configurable.

When registry version metadata provides `dist.integrity` or
`dist.shasum`, packtory verifies the downloaded tarball before
extracting it. `dist.integrity` is checked with strict SRI rules.
`dist.shasum` is checked as SHA-1 hex. If both fields are present, both
must match. Missing digest fields keep the existing compatibility path,
but malformed or mismatched provided metadata fails the command.

## command line interface error reference

### Tarball origin

- `Refusing to download tarball from "<origin>" because it differs from the configured registry origin "<origin>". A tampered registry response could redirect the request and exfiltrate publish credentials.`
    The registry returned a tarball URL on a different origin than the one
    configured. Investigate the registry mirror or proxy in between; a
    legitimate registry serves tarballs from its own origin.
- `Registry returned an invalid tarball URL: "<value>"` , the registry
    response carried a non-URL `dist.tarball`. Almost always a registry
    bug or a tampered response.

### Tarball digest

- `Downloaded tarball failed dist.integrity verification: <reason>`
    The downloaded bytes do not match the registry's SRI metadata, or the
    metadata is not valid strict SRI. Investigate the registry mirror or
    proxy before retrying.
- `Downloaded tarball failed dist.shasum verification: expected <digest>, got <digest>`
    The downloaded bytes do not match the registry's legacy SHA-1 digest.
- `Registry returned invalid dist.shasum "<value>"`
    The registry returned a malformed SHA-1 digest for the latest version.

### Provenance, auto mode

- `Provenance auto mode requires GitHub Actions or GitLab CI. Detected CI: <name>. Use provenance: { type: 'file' } for other environments.`
    , your CI is not natively supported by `auto` mode. Either run from
    GitHub Actions / GitLab CI, or switch to
    `provenance: { type: 'file', path }` and pre-generate the bundle.
- `GitHub Actions provenance needs "permissions: id-token: write" on the workflow job.`
    , add `id-token: write` to the workflow job that runs
    `packtory publish`.
- `GitLab CI provenance needs an "id_tokens" entry with audience "sigstore" exposed as SIGSTORE_ID_TOKEN.`
    , declare the OIDC ID token for the job with audience `sigstore`.

### Provenance, file mode

- `Provenance bundle file "<path>" does not exist.` , generate the
    bundle with your CI's attestation tooling before running packtory.
- `Provenance bundle file "<path>" is not a valid sigstore bundle.`
    , the file is corrupted or was not produced by a supported sigstore
    client. Re-generate it from the current build.
- `Provenance bundle at "<path>" was signed against a different tarball than the one packtory built.`
    , the bundle's signed digest does not match the tarball packtory
    built. Re-generate the bundle from the current source so its digest
    matches.

## What packtory produces

These are the artifacts a packtory publish emits, with links to the
specifications that define them. Use these as inputs for your own
compliance mapping (NTIA Minimum Elements, EU CRA Annex I, SLSA, etc.)
, the matching is your obligation, not packtory's claim.

- When provenance is enabled, a **sigstore-signed in-toto v1
    statement** carrying the
    [SLSA Provenance v1 predicate](https://slsa.dev/spec/v1.0/provenance),
    recorded in the
    [Rekor transparency log](https://docs.sigstore.dev/logging/overview/),
    delivered via
    [npm provenance](https://docs.npmjs.com/generating-provenance-statements).
- When `provenance: { type: 'automatic' }` is enabled, a coherence guarantee
    that `package.json#repository` matches the CI-detected source
    repository, enforced before signing.

## Repository release controls

Packtory's own CI does not check for npm advisories, so its result depends only
on the commit. GitHub reports advisories as Dependabot alerts. Renovate opens
update pull requests for affected direct dependencies and overrides without
waiting for the regular release age. A known advisory does not block a release.
The publish workflow installs from the lockfile without lifecycle scripts,
verifies dependency signatures, and publishes with npm OIDC and provenance.
Automatic release gating requires the checked-out commit to match the main HEAD
whose CI status was checked; a mismatch fails before release analysis or output.

Overrides replace vulnerable transitive versions that their owners still
require, preserving the existing Mocha and Stryker integration. Each override
puts the version selector on the owner only, because Renovate skips replaced
packages that have one.
The remaining [`braces` advisory](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)
has no patched release; it is confined to
Verdaccio's development storage dependency graph.
