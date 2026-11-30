import type { Result } from 'true-myth';
import { describe, expect, test } from 'tstyche';
import type {
    ReleasePlanArtifactState,
    ReleasePlanError,
    ReleasePlanOk,
    ResultFailureType
} from '../../test-libraries/public-package-api-expectations.ts';
import type {
    PackageReleaseAnalysis,
    ReleaseAnalysis,
    ReleaseDiffAllResult,
    ReleasePlan,
    ReleasePlanPackage,
    ReleasePlanRegistryMetadata,
    ReleasePlanResult
} from './packtory.entry-point.ts';

describe('ReleasePlanResult', function () {
    test('is a Result of a release plan with a discriminated failure union', function () {
        expect<ReleasePlanResult>().type.toBe<Result<ReleasePlan, ReleasePlanError>>();
        expect<ReleasePlanError['type']>().type.toBe<ResultFailureType>();
    });

    test('successful release operations produce at least one package', function () {
        type Diff = Extract<ReleaseDiffAllResult, { readonly isOk: true; }>['value'];
        expect<ReleasePlanOk['packages'][0]>().type.toBe<ReleasePlanPackage>();
        expect<ReleasePlanOk['packages']>().type.not.toBeAssignableFrom<readonly []>();
        expect<ReleaseAnalysis['packageAnalyses']>().type.not.toBeAssignableFrom<readonly []>();
        expect<Diff>().type.not.toBeAssignableFrom<readonly []>();
    });

    test('each package exposes planned versions, artifacts, and registry metadata', function () {
        expect<ReleasePlanPackage['name']>().type.toBe<string>();
        expect<ReleasePlanPackage['previousVersion']>().type.toBe<string | undefined>();
        expect<ReleasePlanPackage['nextVersion']>().type.toBe<string>();
        expect<ReleasePlanPackage['artifactState']>().type.toBe<ReleasePlanArtifactState>();
        expect<ReleasePlanPackage['changed']>().type.toBe<boolean>();
        expect<ReleasePlanPackage['previousGitHead']>().type.toBe<string | undefined>();
        expect<ReleasePlanPackage['currentGitHead']>().type.toBe<string | undefined>();
        expect<ReleasePlanPackage['latestRegistryMetadata']>().type.toBe<ReleasePlanRegistryMetadata | undefined>();
    });

    test('each package exposes artifact and source file lists', function () {
        expect<ReleasePlanPackage['artifactFiles']>().type.toBe<readonly string[]>();
        expect<ReleasePlanPackage['changedArtifactFiles']>().type.toBe<readonly [] | readonly string[]>();
        expect<ReleasePlanPackage['sourceFiles']>().type.toBe<readonly string[]>();
        expect<ReleasePlanPackage['changelogDependencyNames']>().type.toBe<readonly string[]>();
        expect<ReleasePlanPackage['changelogDependencyUpdates']>().type.toBe<
            readonly { readonly name: string; readonly version: string; }[]
        >();
        expect<ReleasePlanPackage['changelogSourceFiles']>().type.toBe<readonly string[]>();
    });

    test('release plan artifact status determines the change flag and previous release data', function () {
        type First = Extract<ReleasePlanPackage, { readonly artifactState: 'first-publish'; }>;
        type Changed = Extract<ReleasePlanPackage, { readonly artifactState: 'changed'; }>;
        type Unchanged = Extract<ReleasePlanPackage, { readonly artifactState: 'unchanged'; }>;

        expect<First['previousGitHead']>().type.toBe<undefined>();
        expect<First['previousVersion']>().type.toBe<undefined>();
        expect<First['latestRegistryMetadata']>().type.toBe<undefined>();
        expect<Changed['latestRegistryMetadata']>().type.toBe<ReleasePlanRegistryMetadata>();
        expect<Changed['changed']>().type.toBe<true>();
        expect<Unchanged['changed']>().type.toBe<false>();
        expect<Unchanged['changedArtifactFiles']>().type.toBe<readonly []>();
    });

    test('the artifact state fixes the possible release classifications', function () {
        type First = Extract<ReleasePlanPackage, { readonly artifactState: 'first-publish'; }>;
        type Changed = Extract<ReleasePlanPackage, { readonly artifactState: 'changed'; }>;
        type Unchanged = Extract<ReleasePlanPackage, { readonly artifactState: 'unchanged'; }>;

        expect<First['releaseClassification']>().type.toBe<'first-publish'>();
        expect<Changed['releaseClassification']>().type.toBe<'dependency-only' | 'substantive'>();
        expect<Unchanged['releaseClassification']>().type.toBe<'unchanged'>();
    });

    test('only an existing release has a published version', function () {
        type First = Extract<PackageReleaseAnalysis, { readonly classification: 'first-publish'; }>;
        type Existing = Exclude<PackageReleaseAnalysis, First>;

        expect<First['latestPublishedVersion']>().type.toBe<undefined>();
        expect<Existing['latestPublishedVersion']>().type.toBe<string>();
    });

    test('registry metadata exposes the latest version, publish date, and git head', function () {
        expect<ReleasePlanRegistryMetadata['version']>().type.toBe<string>();
        expect<ReleasePlanRegistryMetadata['publishedAt']>().type.toBe<Date | undefined>();
        expect<ReleasePlanRegistryMetadata['gitHead']>().type.toBe<string | undefined>();
    });

    test('a partial failure carries succeeded package plans and a list of errors', function () {
        type PartialFailure = Extract<ReleasePlanError, { readonly type: 'partial'; }>;
        expect<PartialFailure['succeeded']>().type.toBe<readonly ReleasePlanPackage[]>();
        expect<PartialFailure['failures']>().type.toBe<readonly [Error, ...(readonly Error[])]>();
    });
});
