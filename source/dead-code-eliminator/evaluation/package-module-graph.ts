import { Node as TypeScriptMorphNode, type SourceFile, type Statement } from 'ts-morph';
import { resolveRuntimeModule, type RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { resolveModuleOnce } from './package-resolution.ts';

const maximumModuleExpansions = 256;

function moduleSpecifierOf(statement: Statement): string | undefined {
    if (TypeScriptMorphNode.isImportDeclaration(statement)) {
        return statement.getModuleSpecifierValue();
    }
    return TypeScriptMorphNode.isExportDeclaration(statement) ? statement.getModuleSpecifierValue() : undefined;
}

export function dependencySpecifiers(source: SourceFile): readonly string[] {
    return source.getStatements().map(moduleSpecifierOf).filter(function (specifier) {
        return specifier !== undefined;
    });
}

export function resolvedDependencies(source: SourceFile, resolve: RuntimeModuleResolver): readonly SourceFile[] {
    return dependencySpecifiers(source).flatMap(function (specifier) {
        const dependency = resolveModuleOnce(resolve, specifier, source);
        return dependency === undefined ? [] : [ dependency ];
    });
}

export function staticDependencies(source: SourceFile): readonly SourceFile[] {
    return resolvedDependencies(source, resolveRuntimeModule);
}

export function packageRootOf(source: SourceFile): string {
    const filePath = source.getFilePath();
    const marker = '/node_modules/';
    if (!filePath.includes(marker)) {
        return filePath;
    }
    const nameStart = filePath.lastIndexOf(marker) + marker.length;
    const scopeEnd = filePath.startsWith('@', nameStart) ? filePath.indexOf('/', nameStart) + 1 : nameStart;
    return filePath.slice(0, filePath.indexOf('/', scopeEnd));
}

function cycleStaysInPackage(stack: readonly SourceFile[], repeated: SourceFile): boolean {
    const cycle = stack.slice(stack.indexOf(repeated));
    const root = packageRootOf(repeated);
    return cycle.every(function (module) {
        return packageRootOf(module) === root;
    });
}

function walkPackageGraph(source: SourceFile): boolean {
    const finished = new Set<SourceFile>();
    let expansions = 0;
    function leavesThrough(module: SourceFile, stack: readonly SourceFile[]): boolean {
        if (finished.has(module)) {
            return false;
        }
        expansions += 1;
        const leaves = expansions > maximumModuleExpansions || staticDependencies(module).some(function (dependency) {
            return stack.includes(dependency)
                ? !cycleStaysInPackage(stack, dependency)
                : leavesThrough(dependency, [ ...stack, dependency ]);
        });
        finished.add(module);
        return leaves;
    }
    return !leavesThrough(source, [ source ]);
}

const selfContainedGraphs = new WeakMap<SourceFile, { readonly selfContained: boolean; }>();

export function packageGraphIsSelfContained(source: SourceFile): boolean {
    const known = selfContainedGraphs.get(source) ?? { selfContained: walkPackageGraph(source) };
    selfContainedGraphs.set(source, known);
    return known.selfContained;
}
