import { map } from 'remeda';
import { Result } from 'true-myth';
import type { $ZodType } from 'zod/v4/core';
import { safeParse } from '../common/schema-validation.ts';
import {
    packageListToRecord,
    type PackageConfiguration,
    type PackageConfigurationsByName,
    type PacktoryConfiguration,
    type PacktoryConfigurationWithoutRegistry,
    type PackageSourceConfiguration,
    type PacktoryConfigurationSettings
} from './configuration.ts';
import {
    hasConfigurationIssues,
    prependConfigurationIssues,
    type ConfigurationIssues
} from './configuration-issues.ts';
import { schedulePackageGenerations, type ScheduledPackageGraph } from './package-graph-builder.ts';
import { configurationWithRegistryAndPackageSourcesSchema } from './packtory-configuration-schema.ts';
import { configurationWithPackageSourcesSchema } from './packtory-configuration-without-registry-schema.ts';
import { preparePackagesForGraph, type PreparedPackages } from './pre-graph-validation.ts';

type PackagedConfiguration = {
    readonly packages: readonly PackageConfiguration[];
};

type ConfiguredPackages = { readonly packages: PreparedPackages['configurations']; };

type GraphGenerationPossibleResult<TConfiguration extends PackagedConfiguration> = {
    readonly packtoryConfiguration: ConfiguredPackages & TConfiguration;
    readonly packageSourceFolders: readonly [string, ...(readonly string[])];
    readonly packagesForScheduling: PreparedPackages['packagesForScheduling'];
    readonly duplicateIssues: readonly string[];
};

export type ValidatedConfiguration<TConfiguration extends PackagedConfiguration> = ScheduledPackageGraph & {
    readonly packtoryConfiguration: ConfiguredPackages & TConfiguration;
    readonly packageSourceFolders: readonly [string, ...(readonly string[])];
    readonly packageConfigurations: PackageConfigurationsByName;
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeAdditionalFileDescriptionAliases(value: unknown): unknown {
    if (
        !isRecord(value) ||
        !Object.hasOwn(value, 'sourceFilePath') ||
        Object.hasOwn(value, 'inputFilePath')
    ) {
        return value;
    }

    const { sourceFilePath, ...canonical } = value;
    return {
        ...canonical,
        inputFilePath: sourceFilePath
    };
}

function normalizeAdditionalFileAliases(settings: unknown): unknown {
    if (!isRecord(settings) || !Array.isArray(settings.additionalFiles)) {
        return settings;
    }

    return {
        ...settings,
        additionalFiles: settings.additionalFiles.map(normalizeAdditionalFileDescriptionAliases)
    };
}

function normalizeConfigurationAliases(configuration: unknown): unknown {
    const configurationRecord: Readonly<Record<string, unknown>> = Object.fromEntries(
        Object.entries(new Object(configuration))
    );

    return {
        ...configurationRecord,
        commonPackageSettings: normalizeAdditionalFileAliases(configurationRecord.commonPackageSettings),
        packages: Array.isArray(configurationRecord.packages)
            ? configurationRecord.packages.map(normalizeAdditionalFileAliases)
            : configurationRecord.packages
    };
}

type ResolvedConfiguration<TSettings extends PacktoryConfigurationSettings> = PackagedConfiguration & TSettings;

type ParsedConfigurationWithSources<TSettings extends PacktoryConfigurationSettings> = {
    readonly settings: TSettings;
    readonly packagesWithSources: readonly [PackageSourceConfiguration, ...(readonly PackageSourceConfiguration[])];
};

function validatePreGraphGenerationWithSchema<TSettings extends PacktoryConfigurationSettings>(
    schema: Readonly<$ZodType<ParsedConfigurationWithSources<TSettings>>>,
    configuration: unknown
): Result<GraphGenerationPossibleResult<ResolvedConfiguration<TSettings>>, ConfigurationIssues> {
    const schemaValidationResult = safeParse(schema, normalizeConfigurationAliases(configuration));
    if (!schemaValidationResult.success) {
        return Result.err(schemaValidationResult.error.issues);
    }

    const { settings, packagesWithSources } = schemaValidationResult.data;
    const { duplicateIssues, prepared } = preparePackagesForGraph(settings, packagesWithSources);
    if (prepared.isErr) {
        return Result.err(prependConfigurationIssues(duplicateIssues, prepared.error));
    }

    return Result.ok({
        packtoryConfiguration: { ...settings, packages: prepared.value.configurations },
        duplicateIssues,
        packagesForScheduling: prepared.value.packagesForScheduling,
        packageSourceFolders: map(packagesWithSources, function (entry) {
            return entry.sourcesFolder;
        })
    });
}

function finalizeValidation<TConfiguration extends { readonly packages: readonly PackageConfiguration[]; }>(
    result: Result<GraphGenerationPossibleResult<TConfiguration>, ConfigurationIssues>
): Result<ValidatedConfiguration<TConfiguration>, ConfigurationIssues> {
    if (result.isErr) {
        return Result.err(result.error);
    }

    const { duplicateIssues, packagesForScheduling, packageSourceFolders, packtoryConfiguration } = result.value;
    const generations = schedulePackageGenerations(packagesForScheduling);
    if (generations.isErr) {
        return Result.err(prependConfigurationIssues(duplicateIssues, generations.error));
    }
    if (hasConfigurationIssues(duplicateIssues)) {
        return Result.err(duplicateIssues);
    }

    return Result.ok({
        packtoryConfiguration,
        packageConfigurations: packageListToRecord(packtoryConfiguration.packages),
        ...generations.value,
        packageSourceFolders
    });
}

export type ValidConfigurationResult = ValidatedConfiguration<PacktoryConfiguration>;
export type ValidConfigurationWithoutRegistryResult = ValidatedConfiguration<PacktoryConfigurationWithoutRegistry>;

export function validateConfiguration(configuration: unknown): Result<ValidConfigurationResult, ConfigurationIssues> {
    return finalizeValidation(
        validatePreGraphGenerationWithSchema(
            configurationWithRegistryAndPackageSourcesSchema,
            configuration
        )
    );
}

export function validateConfigurationWithoutRegistry(
    configuration: unknown
): Result<ValidConfigurationWithoutRegistryResult, ConfigurationIssues> {
    return finalizeValidation(
        validatePreGraphGenerationWithSchema(
            configurationWithPackageSourcesSchema,
            configuration
        )
    );
}
