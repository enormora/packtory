import assert from 'node:assert';
import path from 'node:path';
import { createSeedStore, type ExternalSeeds } from '../dead-code-eliminator/cross-bundle/seed-store.ts';
import { getModuleReferenceLiterals } from '../dependency-scanner/module-reference-literals.ts';
import { extractTopLevelBindings } from '../dead-code-eliminator/reachability/binding-extractor.ts';
import {
    bindingIdentifier,
    type ClassifiedFileBindings,
    type FileBindings,
    type IndexedFileBindings
} from '../dead-code-eliminator/reachability/binding-identifier.ts';
import { classifyFileBindings, type SideEffectClassifier } from '../dead-code-eliminator/side-effect-classifier.ts';
import { buildReachabilityIndex, type ReachabilityIndex } from '../dead-code-eliminator/reachability/reachability.ts';
import {
    indexArtifactReferences,
    type ArtifactModuleReference
} from '../dependency-scanner/artifact-module-reference.ts';
import { createProject } from './typescript-project.ts';

export const reportNoSideEffects: SideEffectClassifier = function () {
    return [];
};

const reportDefaultExportEffects: SideEffectClassifier = function (source) {
    return source
        .getStatements()
        .filter(function (statement) {
            return statement.getText().startsWith('export default');
        })
        .map(function (statement) {
            return { statement, kind: 'default export' };
        });
};

function localModuleReferences(
    filePath: string,
    sourceFile: FileBindings['sourceFile']
): readonly ArtifactModuleReference[] {
    return getModuleReferenceLiterals(sourceFile).flatMap(function (literal) {
        const specifier = literal.getLiteralValue();
        if (!specifier.startsWith('.')) {
            return [];
        }
        return {
            type: 'local-code',
            sourceSpecifier: specifier,
            emittedSpecifier: specifier,
            targetFilePath: path.posix.normalize(path.posix.join(path.posix.dirname(filePath), specifier))
        };
    });
}

type FileBindingFixture = FileBindings & IndexedFileBindings;

function bindingsForSource(filePath: string, sourceFile: FileBindings['sourceFile']): FileBindingFixture {
    const moduleReferences = localModuleReferences(filePath, sourceFile);
    return {
        inputFilePath: filePath,
        parsedInputFilePath: sourceFile.getFilePath(),
        targetFilePath: filePath,
        moduleReferences,
        referencesBySpecifier: indexArtifactReferences(moduleReferences),
        sourceFile,
        originalLineFor(node) {
            return node.getStartLineNumber();
        },
        bindings: extractTopLevelBindings(sourceFile)
    };
}

export function fileBindingsFor(filePath: string, content: string): FileBindingFixture {
    const project = createProject({ withFiles: [ { filePath, content } ] });
    return bindingsForSource(filePath, project.getSourceFileOrThrow(filePath));
}

export function multiFileBindingsFor(
    files: readonly { readonly filePath: string; readonly content: string; }[]
): readonly FileBindingFixture[] {
    const project = createProject({
        withFiles: files.map(function (file) {
            return { filePath: file.filePath, content: file.content };
        })
    });
    return files.map(function (file) {
        return bindingsForSource(file.filePath, project.getSourceFileOrThrow(file.filePath));
    });
}

export function classifyReachabilityFixture(files: readonly IndexedFileBindings[]): readonly ClassifiedFileBindings[] {
    return classifyFileBindings(files, reportDefaultExportEffects);
}

export function reachabilityForReExportTarget(entryPointExportDeclaration: string): ReachabilityIndex {
    const files = multiFileBindingsFor([
        {
            filePath: 'entry.ts',
            content: entryPointExportDeclaration
        },
        {
            filePath: 'target.ts',
            content: [
                'function helper() { return 1; }',
                'export function used() { return helper(); }',
                'export function unused() { return 2; }'
            ]
                .join('\n')
        }
    ]);
    return buildReachabilityIndex({
        bundleName: 'package',
        files,
        entryPointFilePaths: new Set([ 'entry.ts' ]),
        classifySideEffects: reportNoSideEffects,
        trace: undefined
    });
}

export function reachabilityForLocalValueExport(entryPointExportDeclaration: string): ReachabilityIndex {
    const files = [
        fileBindingsFor(
            'entry.ts',
            [
                'function buildValue() { return 1; }',
                'const localValue = buildValue();',
                'const unusedValue = 2;',
                entryPointExportDeclaration
            ]
                .join('\n')
        )
    ];
    return buildReachabilityIndex({
        bundleName: 'package',
        files,
        entryPointFilePaths: new Set([ 'entry.ts' ]),
        classifySideEffects: reportNoSideEffects,
        trace: undefined
    });
}

export function assertReExportTargetIsReachable(index: ReachabilityIndex): void {
    assert.ok(index.localReachable.has(bindingIdentifier('target.ts', 'used')));
    assert.ok(index.localReachable.has(bindingIdentifier('target.ts', 'helper')));
    assert.strictEqual(index.localReachable.has(bindingIdentifier('target.ts', 'unused')), false);
}

export function assertLocalValueExportIsReachable(index: ReachabilityIndex): void {
    assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'localValue')));
    assert.ok(index.localReachable.has(bindingIdentifier('entry.ts', 'buildValue')));
    assert.strictEqual(index.localReachable.has(bindingIdentifier('entry.ts', 'unusedValue')), false);
}

export function externalSeedsStartingWith(first: string): ExternalSeeds {
    const store = createSeedStore();
    store.register('package', first);
    const seeds = store.seeds.get('package');
    if (seeds === undefined) {
        assert.fail('Expected registered external seeds');
    }
    return seeds;
}
