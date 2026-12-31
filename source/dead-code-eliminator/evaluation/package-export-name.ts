import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ClassDeclaration,
    type FunctionDeclaration,
    type SourceFile,
    type Statement
} from 'ts-morph';
import { identity, isDefined, isString, sortBy } from 'remeda';
import { resolvePackageModule } from './package-resolution.ts';
import { maximumReexportDepth } from './package-export.ts';
import { isNamedDeclaration } from './package-declaration.ts';
import { exportedNameOf } from './local-specifier-export.ts';

export type ExportNames = readonly string[] | undefined;

type StatementNames = { readonly starred: boolean; readonly names: readonly string[]; };

type KnownExportNames = { readonly names: ExportNames; };

function namedDeclarationExportNames(declaration: ClassDeclaration | FunctionDeclaration): ExportNames {
    if (!declaration.hasExportKeyword()) {
        return [];
    }
    return [ declaration.isDefaultExport() ? 'default' : declaration.getNameOrThrow() ];
}

function variableExportNames(statement: Statement): ExportNames {
    if (!TypeScriptMorphNode.isVariableStatement(statement) || !statement.hasExportKeyword()) {
        return [];
    }
    const names = statement.getDeclarations().map(function (declaration) {
        const name = declaration.getNameNode();
        return name.asKind(SyntaxKind.Identifier)?.getText();
    });
    return names.every(isString) ? names : undefined;
}

function declaredExportNames(statement: Statement): ExportNames {
    if (isNamedDeclaration(statement)) {
        return namedDeclarationExportNames(statement);
    }
    if (TypeScriptMorphNode.isExportAssignment(statement)) {
        return [ 'default' ];
    }
    return variableExportNames(statement);
}

function explicitExportNames(statement: Statement): ExportNames {
    if (!TypeScriptMorphNode.isExportDeclaration(statement)) {
        return declaredExportNames(statement);
    }
    const namespace = statement.getNamespaceExport();
    return namespace === undefined ? statement.getNamedExports().map(exportedNameOf) : [ namespace.getName() ];
}

function starSpecifier(statement: Statement): string | undefined {
    const isNamespaceOrNamed = !TypeScriptMorphNode.isExportDeclaration(statement) ||
        statement.getNamespaceExport() !== undefined || statement.getNamedExports().length > 0;
    return isNamespaceOrNamed ? undefined : statement.getModuleSpecifierValue();
}

function combinedExportNames(explicit: readonly string[], starred: readonly string[]): ExportNames {
    const starNames = starred.filter(function (name) {
        return name !== 'default' && !explicit.includes(name);
    });
    const unique = new Set(starNames);
    return unique.size === starNames.length ? [ ...explicit, ...unique ] : undefined;
}

function statementNames(
    statement: Statement,
    starNames: (specifier: string) => ExportNames
): StatementNames | undefined {
    const specifier = starSpecifier(statement);
    const names = specifier === undefined ? explicitExportNames(statement) : starNames(specifier);
    return names === undefined ? undefined : { starred: specifier !== undefined, names };
}

function namesOf(collected: readonly StatementNames[], starred: boolean): readonly string[] {
    return collected
        .filter(function (entry) {
            return entry.starred === starred;
        })
        .flatMap(function (entry) {
            return entry.names;
        });
}

function exportNamesWithin(source: SourceFile, visiting: ReadonlySet<SourceFile>): ExportNames {
    if (visiting.size > maximumReexportDepth) {
        return undefined;
    }
    const nested = new Set([ ...visiting, source ]);
    function starNames(specifier: string): ExportNames {
        const target = resolvePackageModule(specifier, source);
        if (target === undefined) {
            return undefined;
        }
        return nested.has(target) ? [] : exportNamesWithin(target, nested);
    }
    const collected = source.getStatements().map(function (statement) {
        return statementNames(statement, starNames);
    });
    return collected.every(isDefined)
        ? combinedExportNames(namesOf(collected, false), namesOf(collected, true))
        : undefined;
}

const knownExportNames = new WeakMap<SourceFile, KnownExportNames>();

function sortedExportNames(source: SourceFile): ExportNames {
    const names = exportNamesWithin(source, new Set());
    return names === undefined ? undefined : sortBy(names, identity());
}

export function packageExportNames(source: SourceFile): ExportNames {
    const known = knownExportNames.get(source) ?? { names: sortedExportNames(source) };
    knownExportNames.set(source, known);
    return known.names;
}
