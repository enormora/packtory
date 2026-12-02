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
patch-stryker:
    @git apply --reverse --check --quiet patches/stryker-core-9.6.1-checker-transport.patch || git apply patches/stryker-core-9.6.1-checker-transport.patch
    @git apply --reverse --check --quiet patches/stryker-core-9.6.1-checked-incremental-results.patch || git apply patches/stryker-core-9.6.1-checked-incremental-results.patch
    @git apply --reverse --check --quiet patches/stryker-typescript-checker-9.6.1-grouping.patch || git apply patches/stryker-typescript-checker-9.6.1-grouping.patch
    @git apply --reverse --check --quiet patches/stryker-typescript-checker-9.6.1-watch-scheduling.patch || git apply patches/stryker-typescript-checker-9.6.1-watch-scheduling.patch
    @git apply --reverse --check --quiet patches/stryker-mocha-runner-9.6.1-test-title-matching.patch || git apply patches/stryker-mocha-runner-9.6.1-test-title-matching.patch

test-mutation *ARGS: patch-stryker
    stryker run {{ARGS}}
    node --experimental-strip-types --enable-source-maps ./source/build-support/mutation-timeout/check-mutation-timeouts.entry-point.ts

test-mutation-incremental *ARGS:
    just test-mutation --incremental {{ARGS}}

test-integration:
    mocha --config mocha.config.integration-tests.json

benchmark:
    node --experimental-strip-types --enable-source-maps ./benchmarks/run-benchmarks.ts

publish-dry-run: compile
    packtory publish
