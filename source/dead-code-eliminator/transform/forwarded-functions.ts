import { Node as TypeScriptMorphNode, type ExportDeclaration, type SourceFile } from 'ts-morph';
import type { LoadedCodeResource } from '../loaded-resource.ts';
import { runtimeSourceIsValid } from '../runtime-source-validity.ts';

export type FunctionForwarding = {
    readonly targetFilePath: string;
    readonly names: ReadonlySet<string>;
};

function forwardingDeclaration(source: SourceFile): ExportDeclaration | undefined {
    const [ statement, additional ] = source.getStatements().filter(function (candidate) {
        return !TypeScriptMorphNode.isEmptyStatement(candidate);
    });
    if (
        additional !== undefined || !TypeScriptMorphNode.isExportDeclaration(statement) ||
        statement.getAttributes() !== undefined || !runtimeSourceIsValid(source)
    ) {
        return undefined;
    }
    return statement;
}

function forwardedFunctionNames(
    declaration: ExportDeclaration,
    destination: SourceFile
): ReadonlySet<string> | undefined {
    if (
        destination.getStatements().some(function (node) {
            return !TypeScriptMorphNode.isFunctionDeclaration(node) && !TypeScriptMorphNode.isEmptyStatement(node);
        }) || !runtimeSourceIsValid(destination)
    ) {
        return undefined;
    }
    const functions = new Set(
        destination
            .getFunctions()
            .filter(function (candidate) {
                return candidate.hasExportKeyword() && !candidate.isDefaultExport();
            })
            .map(function (candidate) {
                return candidate.getNameNodeOrThrow().compilerNode.text;
            })
    );
    const exports = declaration.getNamedExports();
    if (
        exports.some(function (exported) {
            return exported.getAliasNode() !== undefined || !functions.has(exported.getNameNode().compilerNode.text);
        })
    ) {
        return undefined;
    }
    return new Set(exports.map(function (exported) {
        return exported.getNameNode().compilerNode.text;
    }));
}

export function forwardedFunctions(
    entry: LoadedCodeResource,
    modules: ReadonlyMap<string, LoadedCodeResource>
): FunctionForwarding | undefined {
    const declaration = forwardingDeclaration(entry.sourceFile);
    if (declaration === undefined) {
        return undefined;
    }
    const specifier = declaration.getModuleSpecifierValue();
    const target = entry.resource.moduleReferences.find(function (reference) {
        return reference.emittedSpecifier === specifier;
    });
    if (target?.type !== 'local-code') {
        return undefined;
    }
    const destination = modules.get(target.targetFilePath);
    const names = destination === undefined ? undefined : forwardedFunctionNames(declaration, destination.sourceFile);
    return names === undefined ? undefined : { targetFilePath: target.targetFilePath, names };
}
