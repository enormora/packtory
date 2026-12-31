import type { AnalyzedBundle, AnalyzedBundleResource } from '../analyzed-bundle.ts';
import { isCodeTargetPath } from '../liveness/runtime-code.ts';
import type { IssueRecorder, BundleIndex } from './module-target-check.ts';

type MissingTargetPathCheck = {
    readonly issues: IssueRecorder;
    readonly index: BundleIndex;
    readonly label: string;
    readonly dependencyName: string;
    readonly targetFilePath: string;
};

function addMissingTargetPathIssue(input: MissingTargetPathCheck): void {
    if (!input.index.resourcesByTargetPath.has(input.targetFilePath)) {
        const source = `${input.index.bundle.name}: ${input.label} ${input.dependencyName}`;
        input.issues.add(`${source} references pruned target file ${input.targetFilePath}`);
    }
}

function checkDependencyMap(
    issues: IssueRecorder,
    index: BundleIndex,
    label: string,
    dependencies: AnalyzedBundle['externalDependencies']
): void {
    for (const dependency of dependencies.values()) {
        for (const reference of dependency.references) {
            addMissingTargetPathIssue({
                issues,
                index,
                label,
                dependencyName: dependency.name,
                targetFilePath: reference.targetFilePath
            });
        }
    }
}

function directDependencyIssue(index: BundleIndex, resource: AnalyzedBundleResource, targetFilePath: string): string {
    return [
        `${index.bundle.name}: ${resource.fileDescription.targetFilePath}`,
        `has direct dependency on pruned target file ${targetFilePath}`
    ]
        .join(' ');
}

function checkDirectDependencies(issues: IssueRecorder, index: BundleIndex, resource: AnalyzedBundleResource): void {
    if (isCodeTargetPath(resource.fileDescription.targetFilePath)) {
        for (const targetFilePath of resource.directDependencies) {
            if (!targetFilePath.endsWith('.map') && !index.resourcesByTargetPath.has(targetFilePath)) {
                issues.add(directDependencyIssue(index, resource, targetFilePath));
            }
        }
    }
}

function checkSubstitutedSourcePathPackages(issues: IssueRecorder, index: BundleIndex): void {
    for (const packageName of index.bundle.substitutedInputFilePathsByPackageName.keys()) {
        if (!index.bundle.linkedBundleDependencies.has(packageName)) {
            issues.add([
                `${index.bundle.name}: substituted source paths keep package ${packageName}`,
                'without linked dependency metadata'
            ]
                .join(' '));
        }
    }
}

export function checkMetadata(issues: IssueRecorder, index: BundleIndex): void {
    checkDependencyMap(issues, index, 'external dependency', index.bundle.externalDependencies);
    checkDependencyMap(issues, index, 'linked bundle dependency', index.bundle.linkedBundleDependencies);
    checkSubstitutedSourcePathPackages(issues, index);
    for (const resource of index.bundle.contents) {
        checkDirectDependencies(issues, index, resource);
    }
}
