import path from 'node:path';
import type { RuntimeModuleResolver } from '../dead-code-eliminator/evaluation/package-resolution.ts';

export const resolveProjectModule: RuntimeModuleResolver = function (specifier, importer) {
    const project = importer.getProject();
    return specifier.startsWith('.')
        ? project.getSourceFile(path.posix.resolve(importer.getDirectoryPath(), specifier))
        : project.getSourceFile(function (source) {
            return source.getFilePath().endsWith(`/node_modules/${specifier}/index.js`);
        });
};
