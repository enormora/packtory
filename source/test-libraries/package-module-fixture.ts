import type { SourceFile } from 'ts-morph';
import { registerModuleResolver } from '../dead-code-eliminator/evaluation/package-resolution.ts';
import { resolveProjectModule } from './project-module-resolver.ts';
import { createProject } from './typescript-project.ts';

export function createPackageEntry(files: Readonly<Record<string, string>>): SourceFile {
    const project = createProject({
        withFiles: Object.entries(files).map(function ([ name, content ]) {
            return { filePath: `/project/node_modules/color-lib/${name}`, content };
        })
    });
    registerModuleResolver(project, resolveProjectModule);
    return project.getSourceFileOrThrow('/project/node_modules/color-lib/index.js');
}
