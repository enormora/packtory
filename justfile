export PATH := './node_modules/.bin:' + env_var('PATH')

default:
    @just --list

compile:
    tsc --build

eslint *OPTIONS:
    node --max-old-space-size=6144 ./node_modules/eslint/bin/eslint.js . --cache --cache-location './target/.eslintcache' --cache-strategy content --max-warnings 0 {{OPTIONS}}

eslint-fix: (eslint '--fix')

lint-dependencies:
    depcruise --config dependency-cruiser.config.js './source/**/*.ts' './integration-tests/*.ts' './integration-tests/**/*.test.ts' './*.js' './*.cjs'

lint-filename:
    ls-lint

lint-unused-code:
    knip
    knip --production

lint-duplication *OPTIONS:
    jscpd source --config jscpd.json {{OPTIONS}}

lint: eslint lint-dependencies lint-filename lint-unused-code lint-duplication

lint-fix: eslint-fix

test: test-unit-with-coverage test-unit-property test-types test-integration

test-unit:
    mocha --config mocha.config.unit-tests.json

test-unit-with-coverage:
    c8 --config .c8rc.json mocha --config mocha.config.unit-tests.json

test-unit-property:
    mocha --config mocha.config.property-tests.json

test-types:
    tstyche

[private]
apply-stryker-patch name:
    @git apply --reverse --check --quiet patches/stryker-{{name}}.patch || git apply patches/stryker-{{name}}.patch

[private]
patch-stryker: (apply-stryker-patch "core-10.3.0-checker-transport") \
                (apply-stryker-patch "instrumenter-10.3.0-coverage-counters") \
                (apply-stryker-patch "mocha-runner-10.3.0-test-title-matching") \
                (apply-stryker-patch "typescript-checker-10.3.0-grouping") \
                (apply-stryker-patch "typescript-checker-10.3.0-source-files")

test-mutation *ARGS: patch-stryker
    # Avoid the Node 26 crash when serializing large checker messages (https://github.com/nodejs/node/issues/66489).
    NODE_COMPILE_CACHE="${NODE_COMPILE_CACHE:-$PWD/target/node-compile-cache}" node --no-json-stringify-fast-path ./node_modules/@stryker-mutator/core/bin/stryker.js run {{ARGS}}
    node --experimental-strip-types --enable-source-maps ./source/build-support/mutation-timeout/check-mutation-timeouts.entry-point.ts

test-mutation-incremental *ARGS:
    just test-mutation --incremental {{ARGS}}

test-integration:
    mocha --config mocha.config.integration-tests.json

benchmark:
    node --experimental-strip-types --enable-source-maps ./benchmarks/run-benchmarks.ts

publish-dry-run: compile
    packtory publish

publish:
    packtory publish --no-dry-run

release-gate:
    node ./target/build/source/packages/github-release-gate/github-release-gate.entry-point.js
