import { Result } from 'true-myth';
import { rootEntryFile } from '../../common/package-root.ts';
import type { PackageConfiguration, PacktoryConfiguration } from '../../configuration/configuration.ts';
import { validateConfiguration as validatePacktoryConfiguration } from '../../configuration/validation.ts';
import type { ConfigurationLoader } from '../configuration-loader.ts';
import type { TerminalSpinnerRenderer } from '../spinner/terminal-spinner-renderer.ts';
import { validateCommandLineInterfacePacktoryConfiguration } from './release-pull-request-configuration.ts';
import { getErrorSymbol, getSuccessSymbol } from './runner-symbols.ts';

type Logger = (message: string) => void;
type InspectableConfiguration = Result<PacktoryConfiguration, readonly string[]>;

export type ConfigurationInspectHandlerDependencies = {
    readonly log: Logger;
    readonly spinnerRenderer: Pick<TerminalSpinnerRenderer, 'stopAll'>;
    readonly configurationLoader: ConfigurationLoader;
};

function formatIssueList(issues: readonly string[]): string {
    return (
        [
            `${getErrorSymbol()} The provided config is invalid, there are ${issues.length} issue(s)`,
            '',
            `- ${issues.join('\n- ')}`
        ]
            .join('\n')
    );
}

function formatDependencyList(dependencies: readonly string[] | undefined): string {
    return dependencies === undefined || dependencies.length === 0
        ? 'none'
        : dependencies.join(', ');
}

function formatRootEntries(roots: PackageConfiguration['roots']): string {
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

function migrationGuidance(packageConfiguration: PackageConfiguration): readonly string[] {
    return packageConfiguration.packageInterface === undefined && Object.keys(packageConfiguration.roots).length > 0
        ? [ '  migration: declare implicit exports in publicEntries with explicit specifiers' ]
        : [];
}

function formatPackageSummary(configuration: PacktoryConfiguration): readonly string[] {
    const commonSourcesFolder = configuration.commonPackageSettings?.sourcesFolder;
    return configuration.packages.map(function (packageConfiguration) {
        const sourcesFolder = packageConfiguration.sourcesFolder ?? commonSourcesFolder;
        return (
            [
                `- ${packageConfiguration.name}`,
                `  sourcesFolder: ${sourcesFolder}`,
                `  roots: ${formatRootEntries(packageConfiguration.roots)}`,
                `  bundleDependencies: ${formatDependencyList(packageConfiguration.bundleDependencies)}`,
                `  bundlePeerDependencies: ${formatDependencyList(packageConfiguration.bundlePeerDependencies)}`,
                ...migrationGuidance(packageConfiguration)
            ]
                .join('\n')
        );
    });
}

function formatSuccess(configuration: PacktoryConfiguration): string {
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

function validateInspectableConfiguration(configuration: unknown): InspectableConfiguration {
    const commandLineInterfaceResult = validateCommandLineInterfacePacktoryConfiguration(configuration);
    if (commandLineInterfaceResult.isErr) {
        return Result.err(commandLineInterfaceResult.error);
    }
    return validatePacktoryConfiguration(configuration).map(function ({ packtoryConfiguration }) {
        return packtoryConfiguration;
    });
}

function reportInspectResult(log: Logger, result: InspectableConfiguration): number {
    if (result.isErr) {
        log(formatIssueList(result.error));
        return 1;
    }
    log(formatSuccess(result.value));
    return 0;
}

export async function runConfigurationInspectHandler(
    dependencies: ConfigurationInspectHandlerDependencies
): Promise<number> {
    const { log, spinnerRenderer, configurationLoader } = dependencies;
    try {
        const result = validateInspectableConfiguration(await configurationLoader.load());
        spinnerRenderer.stopAll();
        return reportInspectResult(log, result);
    } finally {
        spinnerRenderer.stopAll();
    }
}
