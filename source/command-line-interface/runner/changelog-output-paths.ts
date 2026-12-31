import path from 'node:path';
import type { ChangelogConfiguration, ChangelogOutput } from '../../configuration/changelog-settings.ts';
import type { FileManager } from '../../file-manager/file-manager.ts';

export type PackagePathConfiguration = ChangelogConfiguration['packages'][number];

export type ChangelogDestinationDependencies = {
    readonly fileManager: Pick<FileManager, 'readFile'>;
    readonly workingDirectory: string;
};

type ChangelogOutputFilePath = {
    readonly filePath: string;
    readonly packageName: string | undefined;
};

export type PackageChangelogPaths = Readonly<Record<string, string>>;

function normalizeConfiguredPath(filePath: string): string {
    return filePath.split(/[/\\]/u).join(path.sep);
}

export function resolveRepositoryPath(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    filePath: string
): string {
    return path.resolve(dependencies.workingDirectory, normalizeConfiguredPath(filePath));
}

export function resolvePackageFilePath(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    packageConfiguration: PackagePathConfiguration,
    outputPath: string
): string {
    return path.resolve(
        dependencies.workingDirectory,
        normalizeConfiguredPath(packageConfiguration.sourcesFolder),
        normalizeConfiguredPath(outputPath)
    );
}

function collectRepositoryOutputFilePaths(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    outputs: readonly ChangelogOutput[]
): readonly ChangelogOutputFilePath[] {
    return outputs.flatMap(function (output) {
        if (output.kind !== 'repository-file') {
            return [];
        }
        return { filePath: resolveRepositoryPath(dependencies, output.path), packageName: undefined };
    });
}

function collectPackageOutputFilePathsWithSharedPath(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    configuration: ChangelogConfiguration,
    outputPath: string
): readonly ChangelogOutputFilePath[] {
    return configuration.packages.map(function (packageConfiguration) {
        return {
            filePath: resolvePackageFilePath(dependencies, packageConfiguration, outputPath),
            packageName: packageConfiguration.name
        };
    });
}

function collectPackageOutputFilePathsWithExplicitPaths(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    outputPaths: PackageChangelogPaths
): readonly ChangelogOutputFilePath[] {
    return Object.entries(outputPaths).map(function ([ packageName, outputPath ]) {
        return { filePath: resolveRepositoryPath(dependencies, outputPath), packageName };
    });
}

function collectPackageOutputFilePaths(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    configuration: ChangelogConfiguration,
    outputs: readonly ChangelogOutput[]
): readonly ChangelogOutputFilePath[] {
    return outputs.flatMap(function (output) {
        if (output.kind !== 'package-file') {
            return [];
        }
        if (output.path !== undefined) {
            return collectPackageOutputFilePathsWithSharedPath(dependencies, configuration, output.path);
        }
        return collectPackageOutputFilePathsWithExplicitPaths(dependencies, output.paths);
    });
}

export function collectChangelogOutputFilePaths(
    dependencies: Pick<ChangelogDestinationDependencies, 'workingDirectory'>,
    configuration: ChangelogConfiguration
): readonly ChangelogOutputFilePath[] {
    const outputs = configuration.changelog?.outputs;
    if (outputs === undefined) {
        return [];
    }
    return [
        ...collectRepositoryOutputFilePaths(dependencies, outputs),
        ...collectPackageOutputFilePaths(dependencies, configuration, outputs)
    ];
}
