import type { Expression, SourceFile } from 'ts-morph';
import { resolveRuntimeModule } from '../dead-code-eliminator/runtime-module-resolution.ts';
import type { AbstractValue } from '../dead-code-eliminator/evaluation/abstract-value.ts';
import { createSourceEvaluation } from '../dead-code-eliminator/evaluation/constant-evaluation.ts';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { createProject } from './typescript-project.ts';

export type PackageFiles = Readonly<Record<string, string>>;

type PackageBundle = {
    readonly analyzed: 'all' | 'bundle';
    readonly bundle: PackageFiles;
    readonly dependency: PackageFiles;
    readonly entry: string;
};

type BundleWithPackage = PackageBundle & {
    readonly select: (source: SourceFile) => Expression;
};

export function topLevelValue(source: SourceFile): Expression {
    return source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
}

function dependencyFilePath(name: string): string {
    if (name.startsWith('/')) {
        return name;
    }
    return name.startsWith('../')
        ? `/project/node_modules/${name.slice(3)}`
        : `/project/node_modules/color-lib/${name}`;
}

export function createPackageBundle(setup: PackageBundle): SourceFile {
    const bundleFiles = Object.entries(setup.bundle).map(function ([ name, content ]) {
        return { filePath: `/project/source/${name}`, content };
    });
    const project = createProject({
        withFiles: [
            ...bundleFiles,
            {
                filePath: '/project/node_modules/color-lib/package.json',
                content: '{"type":"module","exports":"./index.js"}'
            },
            ...Object.entries(setup.dependency).map(function ([ name, content ]) {
                return { filePath: dependencyFilePath(name), content };
            })
        ]
    });
    const bundleSources = bundleFiles.map(function ({ filePath }) {
        return project.getSourceFileOrThrow(filePath);
    });
    establishEvaluationEnvironment(
        setup.analyzed === 'bundle' ? bundleSources : project.getSourceFiles(),
        [],
        resolveRuntimeModule
    );
    return project.getSourceFileOrThrow(`/project/source/${setup.entry}`);
}

export function valueInBundle(setup: BundleWithPackage): AbstractValue | undefined {
    const source = createPackageBundle(setup);
    return createSourceEvaluation(source).knownValue(setup.select(source));
}

export function valueWithPackage(
    analyzed: 'all' | 'bundle',
    content: string,
    files: PackageFiles
): AbstractValue | undefined {
    return valueInBundle({
        analyzed,
        bundle: { 'index.js': `${content}\nexport {};` },
        dependency: files,
        entry: 'index.js',
        select: topLevelValue
    });
}
