import assert from 'node:assert';
import fileSystem from 'node:fs';
import { tmpdir as temporaryDirectory } from 'node:os';
import path from 'node:path';
import {
    bindPackageRootLayout,
    packageRoots,
    type PackageRootLayout
} from '../../source/package-surface/manifest-surface.ts';
import type {
    AnalyzedBundle,
    AnalyzedBundleResource,
    EliminationInput
} from '../../source/dead-code-eliminator/analyzed-bundle.ts';
import { createFileManager, type FileManager } from '../../source/file-manager/file-manager.ts';
import { assertValidDeadCodeEliminationOutput } from '../../source/test-libraries/dead-code-elimination-invariant-assertions.ts';
import { runDeadCodeEliminationProbe } from '../../source/test-libraries/dead-code-elimination-probe.ts';
import {
    collectDeadCodeEliminationTrace,
    createTestEliminator
} from '../../source/test-libraries/eliminator-fixtures.ts';

export type DeadCodeEliminationOracleEntry = {
    readonly bundleName: string;
    readonly targetFilePath: string;
    readonly exportName: string;
};
export type DeadCodeEliminationOracleCase = {
    readonly name: string;
    readonly entry: DeadCodeEliminationOracleEntry;
    readonly eliminationInputs: readonly EliminationInput[];
};
export type DeadCodeEliminationBehaviorComparison = {
    readonly name: string;
    readonly entry: DeadCodeEliminationOracleEntry;
    readonly leftName: string;
    readonly leftBundles: readonly WritableBundle[];
    readonly rightName: string;
    readonly rightBundles: readonly WritableBundle[];
};
type DeadCodeEliminationProbeResult = {
    readonly missingExport: boolean;
    readonly observation: unknown;
};
type WritableBundle = {
    readonly name: string;
    readonly rootLayout: AnalyzedBundle['rootLayout'];
    readonly contents: readonly {
        readonly fileDescription: {
            readonly targetFilePath: string;
            readonly content: string;
        };
    }[];
};
type PackageFileManager = Pick<FileManager, 'writeFile'>;
type PackageWriter = {
    readonly writeResource: (resource: WritableBundle['contents'][number]) => Promise<void>;
};
type RootFileDescription = AnalyzedBundle['rootLayout'] extends PackageRootLayout<infer TRoot> ? TRoot : never;
type RootTransferableFileDescription = NonNullable<RootFileDescription['javaScript']>;
type SecondPassBundle = EliminationInput['bundle'];
type DeadCodeEliminationBehaviorInput = {
    readonly name: string;
    readonly entry: DeadCodeEliminationOracleEntry;
    readonly bundles: readonly WritableBundle[];
};
type DeadCodeEliminationBehaviorObservation = readonly {
    readonly entry: DeadCodeEliminationOracleEntry;
    readonly result: DeadCodeEliminationProbeResult;
}[];
export type VerifiedDeadCodeElimination = {
    readonly bundles: readonly AnalyzedBundle[];
    readonly observations: DeadCodeEliminationBehaviorObservation;
};
const packageManifestContent = '{"type":"module"}\n';
function entryContext(name: string, entry: DeadCodeEliminationOracleEntry): string {
    return `${name}: ${entry.bundleName}/${entry.targetFilePath}#${entry.exportName}`;
}
function verifyEntryBundle(
    name: string,
    entry: DeadCodeEliminationOracleEntry,
    bundles: readonly WritableBundle[],
    phase: string
): void {
    const bundle = bundles.find(function (candidate) {
        return candidate.name === entry.bundleName;
    });
    assert.notStrictEqual(bundle, undefined, `${entryContext(name, entry)} missing ${phase} entry bundle`);
    const resource = bundle?.contents.find(function (candidate) {
        return candidate.fileDescription.targetFilePath === entry.targetFilePath;
    });
    assert.notStrictEqual(resource, undefined, `${entryContext(name, entry)} missing ${phase} entry file`);
}
function assertSafeTargetPath(targetFilePath: string, caseName: string): void {
    const normalizedTargetPath = path.posix.normalize(targetFilePath);
    assert.strictEqual(path.isAbsolute(targetFilePath), false, `${caseName}: target path must be relative`);
    assert.strictEqual(
        normalizedTargetPath === '..' || normalizedTargetPath.startsWith('../'),
        false,
        `${caseName}: target path must stay inside package`
    );
}
function createPackageWriter(fileManager: PackageFileManager, packageFolder: string, caseName: string): PackageWriter {
    const writtenPaths = new Set<string>();
    return {
        async writeResource(resource) {
            const {
                targetFilePath,
                content
            } = resource.fileDescription;
            assertSafeTargetPath(targetFilePath, caseName);
            assert.strictEqual(
                writtenPaths.has(targetFilePath),
                false,
                `${caseName}: duplicate target path ${targetFilePath}`
            );
            writtenPaths.add(targetFilePath);
            await fileManager.writeFile(path.join(packageFolder, targetFilePath), content);
        }
    };
}
async function writeBundleResources(
    fileManager: PackageFileManager,
    packageFolder: string,
    caseName: string,
    bundles: readonly WritableBundle[]
): Promise<void> {
    for (const bundle of bundles) {
        const bundleFolder = path.join(packageFolder, 'node_modules', bundle.name);
        const packageWriter = createPackageWriter(fileManager, bundleFolder, caseName);
        await fileManager.writeFile(path.join(bundleFolder, 'package.json'), packageManifestContent);
        for (const resource of bundle.contents) {
            await packageWriter.writeResource(resource);
        }
    }
}
async function writePackage(caseName: string, bundles: readonly WritableBundle[]): Promise<string> {
    const fileManager = createFileManager({
        hostFileSystem: fileSystem.promises
    });
    const packageFolder = await fileSystem.promises.mkdtemp(
        path.join(temporaryDirectory(), 'packtory-dead-code-elimination-oracle-')
    );
    await fileManager.writeFile(path.join(packageFolder, 'package.json'), packageManifestContent);
    await writeBundleResources(fileManager, packageFolder, caseName, bundles);
    return packageFolder;
}
async function runPackageProbe(
    packageFolder: string,
    entry: DeadCodeEliminationOracleEntry,
    invokeExport: boolean
): Promise<DeadCodeEliminationProbeResult> {
    const entryPath = path.join(packageFolder, 'node_modules', entry.bundleName, entry.targetFilePath);
    const result = await runDeadCodeEliminationProbe(entryPath, entry.exportName, invokeExport);
    assert.deepStrictEqual(
        Object.keys(result as Record<string, unknown>).toSorted(function (left, right) {
            return left.localeCompare(right);
        }),
        [ 'missingExport', 'observation' ],
        'dead code elimination oracle probe returned an unexpected shape'
    );
    const observation = result as DeadCodeEliminationProbeResult;
    assert.strictEqual(observation.missingExport, false, `missing selected export ${entry.exportName}`);
    return observation;
}
function originalBundles(input: DeadCodeEliminationOracleCase): readonly WritableBundle[] {
    return input.eliminationInputs.map(function (eliminationInput) {
        return eliminationInput.bundle;
    });
}
function entryBundles(
    input: DeadCodeEliminationOracleCase,
    bundles: readonly AnalyzedBundle[]
): readonly AnalyzedBundle[] {
    return bundles.filter(function (bundle) {
        return bundle.name === input.entry.bundleName;
    });
}
async function tracedEliminationOutput(input: DeadCodeEliminationOracleCase): Promise<string> {
    return collectDeadCodeEliminationTrace(input.eliminationInputs);
}
async function wrapFailure(input: DeadCodeEliminationOracleCase, phase: string, error: unknown): Promise<Error> {
    const trace = await tracedEliminationOutput(input);
    const traceOutput = trace.length === 0 ? 'dead code elimination trace: no events recorded' : trace;
    const message = error instanceof Error ? error.message : String(error);
    return new Error(`${entryContext(input.name, input.entry)} failed during ${phase}: ${message}\n\n${traceOutput}`, {
        cause: error
    });
}
async function removePackageFolder(packageFolder: string): Promise<void> {
    await fileSystem.promises.rm(packageFolder, {
        recursive: true,
        force: true
    });
}
function observedEntries(input: DeadCodeEliminationBehaviorInput): readonly DeadCodeEliminationOracleEntry[] {
    const roots = input.bundles.flatMap(function (bundle) {
        return Object.values(packageRoots(bundle.rootLayout).roots).flatMap(function (root) {
            if (root.javaScript === undefined) {
                return [];
            }
            return {
                bundleName: bundle.name,
                targetFilePath: root.javaScript.targetFilePath,
                exportName: input.entry.exportName
            };
        });
    });
    const otherRoots = roots.filter(function (entry) {
        return entry.bundleName !== input.entry.bundleName || entry.targetFilePath !== input.entry.targetFilePath;
    });
    return [ input.entry, ...otherRoots ];
}
async function observeWrittenPackage(
    input: DeadCodeEliminationBehaviorInput,
    packageFolder: string
): Promise<DeadCodeEliminationBehaviorObservation> {
    const observations = [];
    for (const entry of observedEntries(input)) {
        verifyEntryBundle(input.name, entry, input.bundles, 'observed');
        const invokeExport = entry.bundleName === input.entry.bundleName &&
            entry.targetFilePath === input.entry.targetFilePath;
        observations.push({
            entry,
            result: await runPackageProbe(packageFolder, entry, invokeExport)
        });
    }
    return observations;
}
export async function observeDeadCodeEliminationBehavior(
    input: DeadCodeEliminationBehaviorInput
): Promise<DeadCodeEliminationBehaviorObservation> {
    const packageFolder = await writePackage(input.name, input.bundles);
    try {
        return await observeWrittenPackage(input, packageFolder);
    } finally {
        await removePackageFolder(packageFolder);
    }
}
async function observeComparedPrograms(
    input: DeadCodeEliminationBehaviorComparison
): Promise<readonly [DeadCodeEliminationBehaviorObservation, DeadCodeEliminationBehaviorObservation]> {
    const observations = [
        observeDeadCodeEliminationBehavior({
            name: input.name,
            entry: input.entry,
            bundles: input.leftBundles
        }),
        observeDeadCodeEliminationBehavior({
            name: input.name,
            entry: input.entry,
            bundles: input.rightBundles
        })
    ] as const;
    try {
        return await Promise.all(observations);
    } finally {
        await Promise.allSettled(observations);
    }
}
export async function assertDeadCodeEliminationBehaviorEquivalent(
    input: DeadCodeEliminationBehaviorComparison
): Promise<DeadCodeEliminationBehaviorObservation> {
    verifyEntryBundle(input.name, input.entry, input.leftBundles, input.leftName);
    verifyEntryBundle(input.name, input.entry, input.rightBundles, input.rightName);
    const [ left, right ] = await observeComparedPrograms(input);
    assert.deepStrictEqual(
        right.map(function (observation) {
            return observation.entry;
        }),
        left.map(function (observation) {
            return observation.entry;
        }),
        'changed observable runtime roots'
    );
    for (const [ index, observation ] of left.entries()) {
        assert.deepStrictEqual(
            right[index]?.result,
            observation.result,
            `${
                entryContext(
                    input.name,
                    observation.entry
                )
            } changed observable behavior from ${input.leftName} to ${input.rightName}`
        );
    }
    return left;
}
async function eliminateDeadCodeForOracle(input: DeadCodeEliminationOracleCase): Promise<readonly AnalyzedBundle[]> {
    const eliminated = await createTestEliminator().eliminate(input.eliminationInputs);
    verifyEntryBundle(input.name, input.entry, eliminated, 'eliminated');
    assertValidDeadCodeEliminationOutput(input.name, entryBundles(input, eliminated));
    return eliminated;
}
export async function eliminateDeadCodeAndAssertAllOutputValid(
    input: DeadCodeEliminationOracleCase
): Promise<readonly AnalyzedBundle[]> {
    try {
        const eliminated = await eliminateDeadCodeForOracle(input);
        assertValidDeadCodeEliminationOutput(input.name, eliminated);
        return eliminated;
    } catch (error: unknown) {
        throw await wrapFailure(input, 'output validation', error);
    }
}
export async function assertDeadCodeEliminationEquivalent(
    input: DeadCodeEliminationOracleCase
): Promise<VerifiedDeadCodeElimination> {
    try {
        const original = originalBundles(input);
        const eliminated = await eliminateDeadCodeForOracle(input);
        verifyEntryBundle(input.name, input.entry, original, 'original');
        const observations = await assertDeadCodeEliminationBehaviorEquivalent({
            name: input.name,
            entry: input.entry,
            leftName: 'original',
            leftBundles: original,
            rightName: 'eliminated',
            rightBundles: eliminated
        });
        return {
            bundles: eliminated,
            observations
        };
    } catch (error: unknown) {
        throw await wrapFailure(input, 'oracle comparison', error);
    }
}
function targetPathsFor(bundle: WritableBundle): readonly string[] {
    return bundle
        .contents
        .map(function (resource) {
            return resource.fileDescription.targetFilePath;
        })
        .toSorted(function (left, right) {
            return left.localeCompare(right);
        });
}
function assertTargetPathsEqual(
    caseName: string,
    left: readonly WritableBundle[],
    right: readonly WritableBundle[]
): void {
    for (const leftBundle of left) {
        const rightBundle = right.find(function (candidate) {
            return candidate.name === leftBundle.name;
        });
        if (rightBundle === undefined) {
            assert.fail(`${caseName}: missing second-pass bundle ${leftBundle.name}`);
        }
        assert.deepStrictEqual(
            targetPathsFor(rightBundle),
            targetPathsFor(leftBundle),
            `${caseName}: second pass changed target paths for ${leftBundle.name}`
        );
    }
}
function resourceForRoot(
    bundle: AnalyzedBundle,
    fileDescription: RootTransferableFileDescription
): AnalyzedBundleResource {
    const resource = bundle.contents.find(function (candidate) {
        return candidate.fileDescription.inputFilePath === fileDescription.inputFilePath;
    }) ?? bundle.contents.find(function (candidate) {
        return candidate.fileDescription.targetFilePath === fileDescription.targetFilePath;
    });
    if (resource === undefined) {
        throw new Error(`${bundle.name}: emitted output is missing root ${fileDescription.targetFilePath}`);
    }
    return resource;
}
function refreshFileDescription(
    bundle: AnalyzedBundle,
    fileDescription: RootTransferableFileDescription
): RootTransferableFileDescription {
    const resource = resourceForRoot(bundle, fileDescription);
    return {
        ...fileDescription,
        content: resource.fileDescription.content,
        inputFilePath: resource.fileDescription.inputFilePath,
        targetFilePath: resource.fileDescription.targetFilePath
    };
}
function refreshRoot(bundle: AnalyzedBundle, root: RootFileDescription): RootFileDescription {
    if (root.json !== undefined) {
        return {
            json: refreshFileDescription(bundle, root.json)
        };
    }
    if (root.javaScript === undefined) {
        return {
            declarationFile: refreshFileDescription(bundle, root.declarationFile)
        };
    }
    if (root.declarationFile === undefined) {
        return {
            javaScript: refreshFileDescription(bundle, root.javaScript)
        };
    }
    return {
        javaScript: refreshFileDescription(bundle, root.javaScript),
        declarationFile: refreshFileDescription(bundle, root.declarationFile)
    };
}
function refreshRoots(bundle: AnalyzedBundle): Readonly<Record<string, RootFileDescription>> {
    return Object.fromEntries(
        Object.entries(packageRoots(bundle.rootLayout).roots).map(function ([ rootIdentifier, root ]) {
            return [ rootIdentifier, refreshRoot(bundle, root) ];
        })
    );
}
function linkedBundleForSecondPass(bundle: AnalyzedBundle): SecondPassBundle {
    return {
        ...bundle,
        contents: bundle.contents,
        rootLayout: bindPackageRootLayout({
            name: bundle.name,
            roots: refreshRoots(bundle),
            surface: packageRoots(bundle.rootLayout).declaredSurface
        })
    };
}
function secondPassInputs(
    input: DeadCodeEliminationOracleCase,
    firstPass: readonly AnalyzedBundle[]
): readonly EliminationInput[] {
    return input.eliminationInputs.map(function (eliminationInput) {
        const analyzed = firstPass.find(function (bundle) {
            return bundle.name === eliminationInput.bundle.name;
        });
        if (analyzed === undefined) {
            assert.fail(`${input.name}: missing first-pass bundle ${eliminationInput.bundle.name}`);
        }
        return {
            ...eliminationInput,
            bundle: linkedBundleForSecondPass(analyzed)
        };
    });
}
export async function assertDeadCodeEliminationIdempotent(input: DeadCodeEliminationOracleCase): Promise<void> {
    let tracedInput = input;
    try {
        const firstPass = await eliminateDeadCodeForOracle(input);
        tracedInput = {
            ...input,
            name: `${input.name} second pass`,
            eliminationInputs: secondPassInputs(input, firstPass)
        };
        const secondPass = await createTestEliminator().eliminate(tracedInput.eliminationInputs);
        verifyEntryBundle(input.name, input.entry, secondPass, 'second-pass eliminated');
        assertValidDeadCodeEliminationOutput(input.name, secondPass);
        assertTargetPathsEqual(input.name, firstPass, secondPass);
        await assertDeadCodeEliminationBehaviorEquivalent({
            name: input.name,
            entry: input.entry,
            leftName: 'once eliminated',
            leftBundles: firstPass,
            rightName: 'twice eliminated',
            rightBundles: secondPass
        });
    } catch (error: unknown) {
        throw await wrapFailure(tracedInput, 'idempotence comparison', error);
    }
}
