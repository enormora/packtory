import { expect, test } from 'tstyche';
import type { AnalyzedBundleResource } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { AnalyzedBundleResourceOverrides } from '../test-libraries/bundle-fixtures.ts';
import type { LinkedBundle, LinkedBundleResource } from './linked-bundle.ts';
import type { ImportPathReplacementResult } from './source-modifier/import-paths.ts';

test('indexed source-map transform sequences cannot be empty', function () {
    type Transforms = LinkedBundle['sourceMapTransformsByTargetPath'];
    expect<Transforms>().type.not.toBeAssignableFrom<ReadonlyMap<string, readonly []>>();
});

test('copied assets cannot have imports, dependencies, or substitutions', function () {
    type CopiedAsset = Extract<LinkedBundleResource, { readonly isExplicitlyIncluded: true; }>;
    type AnalyzedAsset = Extract<AnalyzedBundleResource, { readonly isExplicitlyIncluded: true; }>;

    expect<CopiedAsset['isSubstituted']>().type.toBe<false>();
    expect<CopiedAsset['moduleReferences']>().type.toBe<readonly []>();
    expect<CopiedAsset['directDependencies']>().type.toBe<ReadonlySet<never>>();
    expect<AnalyzedAsset['directDependencies']>().type.toBe<CopiedAsset['directDependencies']>();
    expect<AnalyzedBundleResourceOverrides>().type.not.toBeAssignableFrom<{
        readonly isExplicitlyIncluded: true;
        readonly directDependencies: ReadonlySet<string>;
    }>();
});

test('linked and analyzed generated manifests cannot acquire dependency metadata', function () {
    type Generated = Extract<LinkedBundleResource, { readonly isGeneratedManifest: true; }>;
    type Analyzed = Extract<AnalyzedBundleResource, { readonly isGeneratedManifest: true; }>;

    expect<Generated['isSubstituted']>().type.toBe<false>();
    expect<Generated['moduleReferences']>().type.toBe<readonly []>();
    expect<Generated['directDependencies']>().type.toBe<ReadonlySet<never>>();
    expect<Analyzed['moduleReferences']>().type.toBe<Generated['moduleReferences']>();
});

test('a source-map transform requires at least one rewritten dependency reference', function () {
    type Unchanged = Extract<ImportPathReplacementResult, { readonly sourceMapTransform: undefined; }>;
    type Rewritten = Exclude<ImportPathReplacementResult, Unchanged>;
    expect<Unchanged['dependencyReferences']>().type.toBe<readonly []>();
    expect<Rewritten['dependencyReferences']>().type.not.toBeAssignableFrom<readonly []>();
});
