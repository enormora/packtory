import { rootEntryFile } from '../../common/package-root.ts';
import type { CommandLineInterfacePacktoryConfiguration } from './release-pull-request-configuration-schema.ts';
import { getSuccessSymbol } from './runner-symbols.ts';

function formatDependencyList(dependencies: readonly string[] | undefined): string {
    return dependencies === undefined || dependencies.length === 0
        ? 'none'
        : dependencies.join(', ');
}

function formatRootEntries(roots: CommandLineInterfacePacktoryConfiguration['packages'][number]['roots']): string {
    return (
        Object
            .entries(roots)
            .map(function ([ name, root ]) {
                const declarationFile = root.javaScript === undefined || root.declarationFile === undefined
                    ? ''
                    : `, d.ts: ${root.declarationFile}`;
                return `${name}: ${rootEntryFile(root)}${declarationFile}`;
            })
            .join('; ')
    );
}

function formatPackageSummary(configuration: CommandLineInterfacePacktoryConfiguration): readonly string[] {
    const commonSourcesFolder = configuration.commonPackageSettings?.sourcesFolder;
    return configuration.packages.map(function (packageConfiguration) {
        const sourcesFolder = packageConfiguration.sourcesFolder ?? commonSourcesFolder;
        return (
            [
                `- ${packageConfiguration.name}`,
                `  sourcesFolder: ${sourcesFolder}`,
                `  roots: ${formatRootEntries(packageConfiguration.roots)}`,
                `  bundleDependencies: ${formatDependencyList(packageConfiguration.bundleDependencies)}`,
                `  bundlePeerDependencies: ${formatDependencyList(packageConfiguration.bundlePeerDependencies)}`
            ]
                .join('\n')
        );
    });
}

export function formatSuccess(configuration: CommandLineInterfacePacktoryConfiguration): string {
    const packageCount = `${configuration.packages.length} package(s)`;
    return (
        [
            `${getSuccessSymbol()} Config is valid`,
            `Packages: ${packageCount}`,
            ...formatPackageSummary(configuration)
        ]
            .join('\n')
    );
}
