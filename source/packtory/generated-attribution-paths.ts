import path from 'node:path';
import type { ChangelogOutput } from '../configuration/changelog-settings.ts';

function normalizeConfiguredPath(filePath: string): string {
    return filePath.split(/[/\\]/u).join(path.sep);
}

function resolveRepositoryPath(repositoryFolder: string, filePath: string): string {
    return path.resolve(repositoryFolder, normalizeConfiguredPath(filePath));
}

function resolveRepositoryRelativePath(repositoryFolder: string, filePath: string): string | undefined {
    const relativePath = path.relative(repositoryFolder, filePath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        return undefined;
    }
    return relativePath.split(path.sep).join('/');
}

export function collectGeneratedAttributionPaths(
    repositoryFolder: string,
    outputs: readonly ChangelogOutput[],
    packageSourceFolders: readonly string[]
): readonly string[] {
    const fileOutputs = outputs.filter(function (output) {
        return output.kind !== 'github-release';
    });
    const paths = fileOutputs.flatMap(function (output) {
        if (output.kind === 'repository-file') {
            return resolveRepositoryPath(repositoryFolder, output.path);
        }
        if (output.paths !== undefined) {
            return Object.values(output.paths).map(function (outputPath) {
                return resolveRepositoryPath(repositoryFolder, outputPath);
            });
        }
        return packageSourceFolders.map(function (sourcesFolder) {
            return path.resolve(
                repositoryFolder,
                normalizeConfiguredPath(sourcesFolder),
                normalizeConfiguredPath(output.path)
            );
        });
    });
    return Array.from(
        new Set(
            paths.flatMap(function (filePath) {
                const relativePath = resolveRepositoryRelativePath(repositoryFolder, filePath);
                return relativePath ?? [];
            })
        )
    );
}
