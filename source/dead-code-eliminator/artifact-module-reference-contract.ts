import { isBuiltin } from 'node:module';
import { getModuleReferenceLiterals } from '../dependency-scanner/module-reference-literals.ts';
import { indexArtifactReferences } from '../dependency-scanner/artifact-module-reference.ts';
import type { FileBindings, IndexedFileBindings } from './reachability/binding-identifier.ts';

type ArtifactReferenceContract = {
    readonly bundleName: string;
    readonly files: readonly FileBindings[];
};

function missingReferenceIssue(
    bundleName: string,
    targetFilePath: string,
    emittedSpecifier: string
): string {
    return `${bundleName}: ${targetFilePath} is missing artifact module reference for "${emittedSpecifier}"`;
}

function fileIssues(
    bundleName: string,
    file: IndexedFileBindings
): readonly string[] {
    return getModuleReferenceLiterals(file.sourceFile).flatMap(function (literal) {
        const emittedSpecifier = literal.getLiteralValue();
        return isBuiltin(emittedSpecifier) || file.referencesBySpecifier.has(emittedSpecifier)
            ? []
            : missingReferenceIssue(bundleName, file.targetFilePath, emittedSpecifier);
    });
}

export function bindArtifactModuleReferences(input: ArtifactReferenceContract): readonly IndexedFileBindings[] {
    const files = input.files.map(function ({ moduleReferences, ...file }) {
        return { ...file, referencesBySpecifier: indexArtifactReferences(moduleReferences) };
    });
    const issues = files.flatMap(function (file) {
        return fileIssues(input.bundleName, file);
    });
    if (issues.length > 0) {
        throw new Error(`Dead code elimination artifact reference contract failed:\n${issues.join('\n')}`);
    }
    return files;
}
