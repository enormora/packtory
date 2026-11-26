import { Node as TypeScriptMorphNode, type SourceFile, type Statement } from 'ts-morph';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';

const maximumModuleExpansions = 256;

function moduleSpecifierOf(statement: Statement): string | undefined {
    if (TypeScriptMorphNode.isImportDeclaration(statement)) {
        return statement.getModuleSpecifierValue();
    }
    return TypeScriptMorphNode.isExportDeclaration(statement) ? statement.getModuleSpecifierValue() : undefined;
}

function staticDependencies(source: SourceFile): readonly SourceFile[] {
    return source.getStatements().flatMap(function (statement) {
        const specifier = moduleSpecifierOf(statement);
        const dependency = specifier === undefined ? undefined : resolveRuntimeModule(specifier, source);
        return dependency === undefined ? [] : [ dependency ];
    });
}

export function packageGraphIsAcyclic(source: SourceFile): boolean {
    const finished = new Set<SourceFile>();
    let expansions = 0;
    function exceedsExpansions(module: SourceFile): boolean {
        if (finished.has(module)) {
            return false;
        }
        expansions += 1;
        const exceeded = expansions > maximumModuleExpansions || staticDependencies(module).some(exceedsExpansions);
        finished.add(module);
        return exceeded;
    }
    return !exceedsExpansions(source);
}
