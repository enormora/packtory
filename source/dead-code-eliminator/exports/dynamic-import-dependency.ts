import { Node as TypeScriptMorphNode, SyntaxKind, type CallExpression, type SourceFile } from 'ts-morph';
import { isDefined } from 'remeda';
import { dynamicImportProperties } from '../reachability/dynamic-import-properties.ts';
import { dynamicImportSpecifier } from '../dynamic-import-specifier.ts';
import type { ModuleExportLinks } from './module-export-dependencies.ts';
import type { ModuleGraphTargets } from './module-evaluation-dependencies.ts';

export type DynamicImportLinks = Pick<ModuleExportLinks, 'namespaceTargets' | 'resolveModule'> & {
    readonly evaluated: ModuleGraphTargets['evaluated'];
    readonly sources: readonly SourceFile[];
};

function unknownDynamicDependencies(links: DynamicImportLinks): readonly string[] {
    return links
        .sources
        .filter(function (source) {
            return !source.isDeclarationFile();
        })
        .flatMap(function (source) {
            return [ links.evaluated(source), ...links.namespaceTargets(source, undefined) ].filter(isDefined);
        });
}

export function dynamicImportDependencies(
    call: CallExpression,
    links: DynamicImportLinks
): readonly string[] | undefined {
    if (call.getExpression().getKind() !== SyntaxKind.ImportKeyword) {
        return undefined;
    }
    const specifier = dynamicImportSpecifier(call);
    if (specifier === undefined) {
        return unknownDynamicDependencies(links);
    }
    const source = links.resolveModule(call.getSourceFile(), specifier);
    if (source === undefined) {
        return TypeScriptMorphNode.isStringLiteral(call.getArguments()[0])
            ? undefined
            : unknownDynamicDependencies(links);
    }
    return [
        links.evaluated(source),
        ...links.namespaceTargets(source, dynamicImportProperties(call, source))
    ]
        .filter(isDefined);
}
