import { isCodeTargetPath } from '../liveness/runtime-code.ts';
import { hasDeadCodeEliminationExportedName } from './export-resolution.ts';
import { resolveLocalTarget, type ResolvedTarget, type ModuleCheck } from './module-target-check.ts';

export function checkImportedExport(
    context: ModuleCheck,
    specifier: string,
    exportName: string,
    target: ResolvedTarget
): void {
    const { sourceFile } = target.resource;
    if (sourceFile === undefined) {
        return;
    }
    if (
        !hasDeadCodeEliminationExportedName({
            maximumDepth: 2,
            mode: context.mode,
            targetPath: target.targetPath,
            exportName,
            sourceFile,
            resolver: {
                resolve(importerTargetPath, mode, targetSpecifier) {
                    const moduleContext = { ...context, mode, importerTargetPath };
                    const resolvedTarget = resolveLocalTarget(moduleContext, targetSpecifier);
                    return resolvedTarget === undefined
                        ? undefined
                        : {
                            targetPath: resolvedTarget.targetPath,
                            sourceFile: resolvedTarget.resource.sourceFile,
                            targetOnly: !isCodeTargetPath(resolvedTarget.targetPath)
                        };
                }
            }
        })
    ) {
        const location = `${context.index.bundle.name}: ${context.importerTargetPath}`;
        const source = `imports ${exportName} from ${specifier}`;
        const problem = `but ${target.targetPath} does not export it in ${context.mode} mode`;
        context.issues.add(`${location} ${source}, ${problem}`);
    }
}
