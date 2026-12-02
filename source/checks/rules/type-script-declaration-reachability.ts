import { breadthFirstClosure } from '../../directed-graph/breadth-first-closure.ts';
import { declarationCandidatesFor, isRelativeSpecifier } from './type-script-declaration-paths.ts';

export type DeclarationReferences = {
    readonly declarationPaths: ReadonlySet<string>;
    readonly rootPaths: ReadonlySet<string>;
    readonly moduleSpecifiersOf: (declarationPath: string) => readonly string[];
};

function referencedDeclarationPaths(references: DeclarationReferences, declarationPath: string): readonly string[] {
    return references
        .moduleSpecifiersOf(declarationPath)
        .filter(isRelativeSpecifier)
        .flatMap(function (specifier) {
            return declarationCandidatesFor(declarationPath, specifier);
        })
        .filter(function (candidate) {
            return references.declarationPaths.has(candidate);
        });
}

export function reachableDeclarationPaths(references: DeclarationReferences): ReadonlySet<string> {
    const roots = references.rootPaths.values().filter(function (root) {
        return references.declarationPaths.has(root);
    });
    return breadthFirstClosure(
        roots,
        function (declarationPath) {
            return referencedDeclarationPaths(references, declarationPath);
        },
        undefined,
        undefined
    );
}
