import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { RuleRunInput } from '../rule.ts';
import { duplicateMessage, hasMultipleOwners } from './duplicate-detection.ts';
import { collectFileOwnership, type OwnerInformation } from './file-ownership.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['noDuplicatedFiles'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type PerPackageConfiguration = Readonly<z.infer<RuleSchemas['perPackageSchema']>>;
type RunInput = RuleRunInput<RuleName, GlobalConfiguration, PerPackageConfiguration>;

function everyOwnerConsents(
    filePath: string,
    owners: readonly OwnerInformation[],
    perPackageSettings: RunInput['perPackageSettings']
): boolean {
    return owners.every(function (owner) {
        const allowList = perPackageSettings.get(owner.bundleName)?.noDuplicatedFiles?.allowList;
        return allowList?.includes(filePath) ?? false;
    });
}

function findDuplicateIssues(
    bundles: readonly AnalyzedBundle[],
    perPackageSettings: RunInput['perPackageSettings'],
    globalConfiguration: GlobalConfiguration
): readonly string[] {
    const globallyAllowed = new Set(globalConfiguration.allowList);
    return Array.from(collectFileOwnership(bundles)).flatMap(function ([ filePath, owners ]) {
        if (!hasMultipleOwners(owners)) {
            return [];
        }
        const message = duplicateMessage(filePath, owners);
        if (
            message === undefined || globallyAllowed.has(filePath) ||
            everyOwnerConsents(filePath, owners, perPackageSettings)
        ) {
            return [];
        }
        return message;
    });
}

export async function checkDuplicatedFiles(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noDuplicatedFiles;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }
    return findDuplicateIssues(input.bundles, input.perPackageSettings, globalConfiguration);
}
