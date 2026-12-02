import path from 'node:path';
import type { FileDescription } from '../file-manager/file-description.ts';
import { explicitExecutableTargetPaths, type ArtifactSourcePackage } from '../published-package/published-package.ts';
import type { ArtifactDescriptor } from '../report/inspectors/inspect-artifact-sizes.ts';

function applyPrefix(filePath: string, prefix: string | undefined): string {
    return prefix === undefined ? filePath : path.join(prefix, filePath);
}

export function collectArtifactContents(
    bundle: ArtifactSourcePackage,
    prefix: string | undefined,
    extraFiles: readonly FileDescription[]
): readonly FileDescription[] {
    const executableTargets = explicitExecutableTargetPaths(bundle);
    const artifactContents: FileDescription[] = [
        {
            ...bundle.manifestFile,
            filePath: applyPrefix(bundle.manifestFile.filePath, prefix)
        }
    ];

    for (const entry of bundle.contents) {
        if (!entry.isGeneratedManifest) {
            artifactContents.push({
                filePath: applyPrefix(entry.fileDescription.targetFilePath, prefix),
                content: entry.fileDescription.content,
                isExecutable: entry.fileDescription.isExecutable ||
                    executableTargets.has(entry.fileDescription.targetFilePath)
            });
        }
    }

    for (const extraFile of extraFiles) {
        artifactContents.push({
            filePath: applyPrefix(extraFile.filePath, prefix),
            content: extraFile.content,
            isExecutable: extraFile.isExecutable
        });
    }

    return artifactContents;
}

function describeGeneratedArtifact(file: FileDescription, prefix: string | undefined): FileDescription {
    return {
        filePath: applyPrefix(file.filePath, prefix),
        content: file.content,
        isExecutable: file.isExecutable
    };
}

export function describeArtifactsForReport(
    bundle: ArtifactSourcePackage,
    prefix: string | undefined,
    extraFiles: readonly FileDescription[]
): readonly ArtifactDescriptor[] {
    return [
        describeGeneratedArtifact(bundle.manifestFile, prefix),
        ...bundle.contents.flatMap(function (entry) {
            if (entry.isGeneratedManifest) {
                return [];
            }
            return {
                filePath: applyPrefix(entry.fileDescription.targetFilePath, prefix),
                content: entry.fileDescription.content,
                isExecutable: entry.fileDescription.isExecutable,
                inputFilePath: entry.fileDescription.inputFilePath,
                isSubstituted: entry.isSubstituted
            };
        }),
        ...extraFiles.map(function (entry) {
            return describeGeneratedArtifact(entry, prefix);
        })
    ];
}
