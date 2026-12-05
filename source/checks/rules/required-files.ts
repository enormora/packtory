import { unique } from 'remeda';
import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { RuleRunInput } from '../rule.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['requiredFiles'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type PerPackageConfiguration = Readonly<z.infer<RuleSchemas['perPackageSchema']>>;
type RunInput = RuleRunInput<RuleName, GlobalConfiguration, PerPackageConfiguration>;

function effectiveRequiredFiles(
    globalConfiguration: GlobalConfiguration,
    perPackageConfiguration: PerPackageConfiguration | undefined
): readonly string[] {
    return unique([ ...globalConfiguration.files ?? [], ...perPackageConfiguration?.files ?? [] ]);
}

function findMissingFiles(bundle: AnalyzedBundle, requiredFiles: readonly string[]): readonly string[] {
    const presentTargets = new Set(
        bundle.contents.map(function (resource) {
            return resource.fileDescription.targetFilePath;
        })
    );
    return requiredFiles.filter(function (file) {
        return !presentTargets.has(file);
    });
}

export async function checkRequiredFiles(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.requiredFiles;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(function (bundle) {
        const requiredFiles = effectiveRequiredFiles(
            globalConfiguration,
            input.perPackageSettings.get(bundle.name)?.requiredFiles
        );
        return findMissingFiles(bundle, requiredFiles).map(function (file) {
            return `Package "${bundle.name}" is missing required file "${file}"`;
        });
    });
}
