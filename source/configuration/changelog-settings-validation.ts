import path from 'node:path';
import type { ChangelogOutput, ChangelogSettings } from './changelog-settings.ts';

type PackageChangelogValidationConfiguration = {
    readonly [key: string]: unknown;
    readonly sourcesFolder?: string | undefined;
};

type CommonPackageChangelogValidationConfiguration = {
    readonly [key: string]: unknown;
    readonly sourcesFolder?: string | undefined;
};

type ChangelogValidationConfiguration = {
    readonly [key: string]: unknown;
    readonly changelog?: ChangelogSettings | undefined;
    readonly commonPackageSettings?: CommonPackageChangelogValidationConfiguration | undefined;
    readonly packages: readonly PackageChangelogValidationConfiguration[];
};

function normalizeRelativePath(filePath: string): string {
    return filePath.replaceAll(/[/\\]/gu, '/');
}

function normalizeFilePath(...filePathSegments: readonly string[]): string {
    return path.normalize(path.join(...filePathSegments.map(normalizeRelativePath)));
}

function normalizeChangelogOutputPath(filePath: string): string {
    return path.normalize(normalizeRelativePath(filePath));
}

function collectDuplicateValueIssues(
    values: readonly string[],
    messageFor: (value: string) => string
): readonly string[] {
    const issues: string[] = [];
    const seenValues = new Set<string>();
    const reportedValues = new Set<string>();

    for (const value of values) {
        if (seenValues.has(value) && !reportedValues.has(value)) {
            issues.push(messageFor(value));
            reportedValues.add(value);
        }
        seenValues.add(value);
    }

    return issues;
}

function resolveSourcesFolder(
    packageConfiguration: PackageChangelogValidationConfiguration,
    packtoryConfiguration: ChangelogValidationConfiguration
): string | undefined {
    return packageConfiguration.sourcesFolder ?? packtoryConfiguration.commonPackageSettings?.sourcesFolder;
}

function collectPackageFileDestinationPaths(
    packtoryConfiguration: ChangelogValidationConfiguration,
    output: ChangelogOutput
): readonly string[] {
    if (output.kind !== 'package-file') {
        return [];
    }
    if (output.paths !== undefined) {
        return Object.values(output.paths).map(normalizeChangelogOutputPath);
    }
    return packtoryConfiguration.packages.flatMap(function (packageConfiguration) {
        const sourcesFolder = resolveSourcesFolder(packageConfiguration, packtoryConfiguration);
        if (sourcesFolder === undefined) {
            return [];
        }
        return normalizeFilePath(sourcesFolder, output.path);
    });
}

function validateTargetScopedLabelPattern(pattern: string | undefined): readonly string[] {
    if (pattern === undefined) {
        return [];
    }
    if (!pattern.includes('{targetName}') || !pattern.includes('{label}')) {
        return [ 'changelog.targetScopedLabelPattern must contain {targetName} and {label}' ];
    }
    return [];
}

function collectChangelogOutputIssues(
    packtoryConfiguration: ChangelogValidationConfiguration,
    outputs: readonly ChangelogOutput[]
): readonly string[] {
    const githubReleaseCount = outputs
        .filter(function (output) {
            return output.kind === 'github-release';
        })
        .length;
    const githubReleaseIssues = githubReleaseCount > 1
        ? [ 'changelog.outputs must not contain duplicate github-release outputs' ]
        : [];
    const repositoryFileIssues = collectDuplicateValueIssues(
        outputs.flatMap(function (output) {
            return output.kind === 'repository-file' ? normalizeRelativePath(output.path) : [];
        }),
        function (duplicatePath) {
            return `changelog.outputs must not contain duplicate repository-file path "${duplicatePath}"`;
        }
    );
    const packageFileIssues = collectDuplicateValueIssues(
        outputs.flatMap(function (output) {
            return collectPackageFileDestinationPaths(packtoryConfiguration, output);
        }),
        function (duplicatePath) {
            return [
                'changelog.outputs package-file destinations must resolve to unique files;',
                `"${duplicatePath}" is duplicated`
            ]
                .join(' ');
        }
    );

    return [ ...githubReleaseIssues, ...repositoryFileIssues, ...packageFileIssues ];
}

export function validateChangelogSettings(packtoryConfiguration: ChangelogValidationConfiguration): readonly string[] {
    if (packtoryConfiguration.changelog === undefined) {
        return [];
    }

    const patternIssues = validateTargetScopedLabelPattern(packtoryConfiguration.changelog.targetScopedLabelPattern);
    const { outputs } = packtoryConfiguration.changelog;
    return outputs === undefined
        ? patternIssues
        : [ ...patternIssues, ...collectChangelogOutputIssues(packtoryConfiguration, outputs) ];
}
