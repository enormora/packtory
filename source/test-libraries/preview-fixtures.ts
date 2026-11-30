import type { Except } from 'type-fest';
import type { ArtifactEntry } from '../progress/progress-broadcaster.ts';
import type { ChangedPreviewArtifact } from '../report/preview/artifact-tree-builder.ts';
import type { PreviewDocument } from '../report/preview/preview-document.ts';
import {
    publicBuildAndPublishResult,
    type BuildAndPublishResult,
    type FinalizedBuildResult,
    type PreparedBuildResult,
    type PublicBuildAndPublishResult
} from '../packtory/package-publication.ts';
import type { PreviewPackage } from '../report/preview/preview-package.ts';
import type { BuildReport, PackageReport } from '../report/aggregator/report-types.ts';
import type { AnalyzedBundleResource } from '../dead-code-eliminator/analyzed-bundle.ts';
import { publicationStateFixture, type PublicationFixtureOverrides } from './published-release-artifact-fixtures.ts';
import { versionedBundleWithManifest } from './bundle-fixtures.ts';

export function createAnalyzedResource(
    overrides: Partial<AnalyzedBundleResource['fileDescription']> = {}
): AnalyzedBundleResource {
    return {
        fileDescription: {
            inputFilePath: overrides.inputFilePath ?? '/workspace/source/index.js',
            targetFilePath: overrides.targetFilePath ?? 'source/index.js',
            content: overrides.content ?? 'export const kept = 1;\n',
            isExecutable: overrides.isExecutable ?? false
        },
        directDependencies: new Set<string>(),
        moduleReferences: [],
        isExplicitlyIncluded: false,
        isSubstituted: false,
        analysis: {
            survivingBindings: new Set<string>(),
            sideEffectStatements: [],
            sideEffectImports: new Set<string>()
        }
    };
}

type PreviewBuildContentOverrides = {
    readonly packageName?: string;
    readonly version?: string;
    readonly contents?: readonly AnalyzedBundleResource[];
};
type PreviewBuildOverrides = Partial<Pick<BuildAndPublishResult, 'bundle' | 'extraFiles'>>;
type PreviewBuildData = PreviewBuildContentOverrides & PreviewBuildOverrides;
export type PreviewBuildOptionOverrides = PreviewBuildData & PublicationFixtureOverrides;
type PreparedBuildOverrides = Partial<Pick<PreparedBuildResult, 'publication'>> & PreviewBuildOptionOverrides;
type FinalizedBuildOverrides = PreviewBuildOptionOverrides & {
    readonly publication: Exclude<FinalizedBuildResult['publication'], PreparedBuildResult['publication']>;
};

function previewBundle(overrides: PreviewBuildOptionOverrides): BuildAndPublishResult['bundle'] {
    const packageName = overrides.packageName ?? 'package-a';
    const version = overrides.version ?? '1.0.1';
    return versionedBundleWithManifest({
        name: packageName,
        version,
        manifestFile: { filePath: 'package.json', content: '{}', isExecutable: false },
        packageManifest: { name: packageName, version },
        contents: overrides.contents ?? [ createAnalyzedResource() ]
    });
}

export function createBuildResultFixture(overrides?: PreparedBuildOverrides): PreparedBuildResult;
export function createBuildResultFixture(overrides: FinalizedBuildOverrides): FinalizedBuildResult;
export function createBuildResultFixture(overrides: PreviewBuildOptionOverrides): BuildAndPublishResult;
export function createBuildResultFixture(overrides: PreviewBuildOptionOverrides = {}): BuildAndPublishResult {
    return {
        ...publicationStateFixture(overrides),
        bundle: overrides.bundle ?? previewBundle(overrides),
        extraFiles: overrides.extraFiles ?? []
    };
}

export function createPublicBuildResultFixture(overrides: PreviewBuildOptionOverrides): PublicBuildAndPublishResult {
    return publicBuildAndPublishResult(createBuildResultFixture(overrides));
}

function defaultArtifactPath(kind: ArtifactEntry['kind']): string {
    return kind === 'manifest' ? 'package.json' : 'source/index.js';
}

function defaultArtifactSize(kind: ArtifactEntry['kind']): number {
    return kind === 'manifest' ? 2 : 20;
}

function artifactDetails(overrides: Partial<ArtifactEntry>): Pick<ArtifactEntry, 'kind' | 'path' | 'sizeBytes'> {
    const kind = overrides.kind ?? 'source';
    return {
        kind,
        path: overrides.path ?? defaultArtifactPath(kind),
        sizeBytes: overrides.sizeBytes ?? defaultArtifactSize(kind)
    };
}

function defaultArtifactStatus(kind: ArtifactEntry['kind'], sourcePath: string | undefined): ArtifactEntry['status'] {
    return kind === 'source' || sourcePath !== undefined ? 'changed' : 'generated';
}

export function createArtifactEntryFixture(overrides: Partial<ArtifactEntry> = {}): ArtifactEntry {
    const details = artifactDetails(overrides);
    const status = overrides.status ?? defaultArtifactStatus(details.kind, overrides.sourcePath);
    if (status === 'generated') {
        return { ...details, status, badges: [] };
    }

    return {
        ...details,
        status,
        sourcePath: overrides.sourcePath ?? '/workspace/source/index.js',
        badges: overrides.badges ?? []
    };
}

export function createPackageReportFixture(overrides: Partial<PackageReport> = {}): PackageReport {
    return {
        decisions: {
            version: {
                previousVersion: '1.0.0',
                chosenVersion: '1.0.1',
                trigger: 'auto-patch-bump'
            }
        },
        outputs: {
            tarball: {
                totalBytes: 22,
                entries: [
                    createArtifactEntryFixture({
                        path: 'source/index.js',
                        sourcePath: '/workspace/source/index.js',
                        badges: [ 'dead-code-elimination' ]
                    }),
                    createArtifactEntryFixture({ kind: 'manifest', path: 'package.json', badges: [] })
                ]
            }
        },
        eliminatedSourceFiles: [
            { path: '/workspace/source/unused.js', reason: 'not-emitted-after-analysis', sourceBytes: 14 }
        ],
        timings: { publish: 5 },
        ...overrides
    };
}

export function createBuildReportFixture(overrides: Partial<BuildReport> = {}): BuildReport {
    return {
        schemaVersion: 1,
        generatedAt: '2026-05-11T00:00:00.000Z',
        packages: {
            'package-a': createPackageReportFixture()
        },
        aggregate: { crossBundleLinks: [] },
        ...overrides
    };
}

type WithSourceTree = {
    readonly sourceTree: NonNullable<PreviewPackage['sourceTree']>;
    readonly comparisonRows?: PreviewPackage['comparisonRows'];
};
type WithoutSourceTree = { readonly sourceTree?: undefined; readonly comparisonRows?: undefined; };
type PreviewComparisonOverrides = WithoutSourceTree | WithSourceTree;
type PreviewContentOverrides = Partial<Except<PreviewPackage, 'comparisonRows' | 'sourceTree'>>;
type PreviewPackageOverrides = PreviewComparisonOverrides & PreviewContentOverrides;

export function createPreviewPackageFixture(overrides: PreviewPackageOverrides = {}): PreviewPackage {
    const changedArtifact: ChangedPreviewArtifact = {
        kind: 'source',
        path: 'source/index.js',
        sourcePath: '/workspace/source/index.js',
        sizeBytes: defaultArtifactSize('source'),
        status: 'changed',
        badges: [ 'dead-code-elimination' ],
        diff: [
            {
                header: '@@ -1,1 +1,1 @@',
                lines: [
                    { type: 'remove', text: '-export const removed = 1;' },
                    { type: 'add', text: '+export const kept = 1;' }
                ]
            }
        ]
    };
    const {
        tree: overrideTree,
        changedArtifacts: overrideChangedArtifacts,
        artifactCounts: overrideArtifactCounts,
        sourceTree,
        comparisonRows,
        ...rest
    } = overrides;
    const tree: PreviewPackage['tree'] = overrideTree ?? [
        {
            path: 'package.json',
            name: 'package.json',
            depth: 0,
            type: 'file',
            artifact: createArtifactEntryFixture({ kind: 'manifest', path: 'package.json', badges: [] })
        },
        {
            path: 'source',
            name: 'source',
            depth: 0,
            type: 'directory'
        },
        {
            path: 'source/index.js',
            name: 'index.js',
            depth: 1,
            type: 'file',
            artifact: changedArtifact
        }
    ];
    const changedArtifacts = overrideChangedArtifacts ??
        tree.flatMap(function (node) {
            if (node.type !== 'file' || node.artifact.diff === undefined) {
                return [];
            }
            return node.artifact;
        });
    const artifactCounts = overrideArtifactCounts ??
        tree.reduce(
            function (counts, node) {
                if (node.type !== 'file') {
                    return counts;
                }
                return {
                    emitted: counts.emitted + 1,
                    changed: counts.changed + (node.artifact.status === 'changed' ? 1 : 0)
                };
            },
            { emitted: 0, changed: 0 }
        );

    return {
        name: 'package-a',
        versionTransition: '1.0.0 -> 1.0.1',
        hasChanges: true,
        openByDefault: true,
        tree,
        changedArtifacts,
        artifactCounts,
        eliminatedSourceFiles: [
            { path: '/workspace/source/unused.js', reason: 'not-emitted-after-analysis', sourceBytes: 14 }
        ],
        diagnostics: createPackageReportFixture({
            decisions: { linker: { rewrites: [] } },
            outputs: { tarball: { entries: [], totalBytes: 0 } }
        }),
        ...rest,
        ...sourceTree === undefined
            ? { sourceTree: undefined, comparisonRows: undefined }
            : { sourceTree, comparisonRows }
    };
}

export function createManifestOnlyPreviewPackageFixture(overrides: PreviewPackageOverrides = {}): PreviewPackage {
    return createPreviewPackageFixture({
        versionTransition: undefined,
        eliminatedSourceFiles: [],
        changedArtifacts: [],
        artifactCounts: { emitted: 1, changed: 0 },
        tree: [
            {
                path: 'package.json',
                name: 'package.json',
                depth: 0,
                type: 'file',
                artifact: createArtifactEntryFixture({ kind: 'manifest', path: 'package.json', badges: [] })
            }
        ],
        diagnostics: { decisions: {}, timings: {} },
        ...overrides
    });
}

export function createDirectoryDiffPreviewPackageFixture(overrides: PreviewPackageOverrides = {}): PreviewPackage {
    return createPreviewPackageFixture({
        changedArtifacts: [],
        artifactCounts: { emitted: 0, changed: 0 },
        tree: [
            {
                path: 'source',
                name: 'source',
                depth: 0,
                type: 'directory'
            }
        ],
        ...overrides
    });
}

type SuccessfulPreviewDocument = Extract<PreviewDocument, { readonly resultType: 'success'; }>;

export function createPreviewDocumentFixture(
    overrides: Partial<SuccessfulPreviewDocument> = {}
): SuccessfulPreviewDocument {
    return {
        title: 'Packtory preview',
        modeLabel: 'Dry run',
        previewable: true,
        resultType: 'success',
        summary: {
            totalPackages: 1,
            changedPackages: 1,
            unchangedPackages: 0,
            failedPackages: 0,
            emittedArtifacts: 2,
            changedArtifacts: 1,
            eliminatedSourceFiles: 1
        },
        issues: [],
        packages: [ createPreviewPackageFixture() ],
        report: createBuildReportFixture({
            packages: {
                'package-a': createPackageReportFixture({
                    decisions: { linker: { rewrites: [] } },
                    outputs: { tarball: { entries: [], totalBytes: 0 } }
                })
            }
        }),
        ...overrides
    };
}
