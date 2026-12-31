import {
    Node as TypeScriptMorphNode,
    type Project,
    type SourceFile,
    type StringLiteral
} from 'ts-morph';
import { getModuleReferenceLiterals } from '../../dependency-scanner/module-reference-literals.ts';
import { isCodeTargetPath, isDeclarationCodeTargetPath } from '../liveness/runtime-code.ts';
import {
    normalizeTargetPath,
    isPackageLikeSpecifier,
    checkTargetExists,
    type IssueRecorder,
    type IndexedResource,
    type BundleForOutputValidation,
    type BundleIndex,
    type ModuleCheck
} from './module-target-check.ts';
import { checkImportDeclaration } from './import-check.ts';
import { checkExportDeclaration } from './export-check.ts';
import { checkMetadata } from './bundle-metadata-check.ts';

function checkModuleReferenceLiteral(context: ModuleCheck, literal: StringLiteral): void {
    const specifier = literal.getLiteralValue();
    if (!isPackageLikeSpecifier(specifier)) {
        checkTargetExists(context, specifier);
    }
}

function isStaticModuleSpecifier(literal: StringLiteral): boolean {
    return literal.getFirstAncestor(function (node) {
        return TypeScriptMorphNode.isImportDeclaration(node) || TypeScriptMorphNode.isExportDeclaration(node);
    }) !== undefined;
}

function moduleCheck(issues: IssueRecorder, index: BundleIndex, targetPath: string): ModuleCheck {
    return {
        issues,
        index,
        mode: isDeclarationCodeTargetPath(targetPath) ? 'declaration' : 'runtime',
        importerTargetPath: targetPath
    };
}

function checkStaticModuleGraph(
    issues: IssueRecorder,
    index: BundleIndex,
    targetPath: string,
    sourceFile: SourceFile
): void {
    const context = moduleCheck(issues, index, targetPath);
    for (const declaration of sourceFile.getImportDeclarations()) {
        checkImportDeclaration(context, declaration);
    }
    for (const declaration of sourceFile.getExportDeclarations()) {
        checkExportDeclaration(context, declaration);
    }
    const dynamicLiterals = getModuleReferenceLiterals(sourceFile).filter(function (moduleLiteral) {
        return !isStaticModuleSpecifier(moduleLiteral);
    });
    for (const literal of dynamicLiterals) {
        checkModuleReferenceLiteral(context, literal);
    }
}

function createBundleIndex(issues: IssueRecorder, bundle: BundleForOutputValidation, project: Project): BundleIndex {
    const resourcesByTargetPath = new Map<string, IndexedResource>();
    for (const resource of bundle.contents) {
        const { targetFilePath, content } = resource.fileDescription;
        const targetPath = normalizeTargetPath(targetFilePath);
        if (resourcesByTargetPath.has(targetPath)) {
            issues.add(`${bundle.name}: duplicate emitted target path ${targetPath}`);
        }
        const sourceFile = isCodeTargetPath(targetPath)
            ? project.createSourceFile(`/${bundle.name}/${targetPath}`, content, { overwrite: true })
            : undefined;
        resourcesByTargetPath.set(targetPath, { resource, sourceFile });
    }
    return { bundle, resourcesByTargetPath };
}

function checkBundle(issues: IssueRecorder, bundle: BundleForOutputValidation, createProject: () => Project): void {
    const index = createBundleIndex(issues, bundle, createProject());
    for (const [ targetPath, resource ] of index.resourcesByTargetPath) {
        const { sourceFile } = resource;
        if (sourceFile !== undefined) {
            checkStaticModuleGraph(issues, index, targetPath, sourceFile);
        }
    }
    checkMetadata(issues, index);
}

export function collectDeadCodeEliminationOutputIssues(
    bundles: readonly BundleForOutputValidation[],
    createProject: () => Project
): readonly string[] {
    const issues: string[] = [];
    const recorder: IssueRecorder = {
        add(issue) {
            issues.push(issue);
        }
    };
    for (const bundle of bundles) {
        checkBundle(recorder, bundle, createProject);
    }
    return issues;
}
