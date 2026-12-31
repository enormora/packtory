import { isString } from 'remeda';
import type { Expression, SourceFile } from 'ts-morph';
import type { ImportedExpressionOrigin } from './abstract-value.ts';
import { isPackageSource, packageExportBinding } from './package-export.ts';
import { packageGraphIsSelfContained } from './package-module-graph.ts';
import { resolvePackageModule } from './package-resolution.ts';
import type { PackageBinding } from './package-declaration.ts';

export function readablePackageSource(
    origin: ImportedExpressionOrigin,
    identifier: Expression
): SourceFile | undefined {
    const importer = identifier.getSourceFile();
    const source = resolvePackageModule(origin.from, importer);
    return source !== undefined && isPackageSource(source) && packageGraphIsSelfContained(source) ? source : undefined;
}

export function importedPackageBinding(
    origin: ImportedExpressionOrigin,
    source: SourceFile
): PackageBinding | undefined {
    const name = origin.path.find(isString);
    return name === undefined ? source : packageExportBinding(source, name);
}
