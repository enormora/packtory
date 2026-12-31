import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    type CheckRuleDefinition,
    pathAllowListGlobalSchema,
    pathAllowListPerPackageSchema,
    type RuleRunInput
} from '../rule.ts';
import { duplicateMessage, hasMultipleOwners } from './duplicate-detection.ts';
import { collectFileOwnership, type OwnerInformation } from './file-ownership.ts';

type RuleName = 'noDuplicatedFiles';
const ruleName: RuleName = 'noDuplicatedFiles';

type GlobalConfiguration = Readonly<z.infer<typeof pathAllowListGlobalSchema>>;
type PerPackageConfiguration = Readonly<z.infer<typeof pathAllowListPerPackageSchema>>;
type RunInput = RuleRunInput<typeof ruleName, GlobalConfiguration, PerPackageConfiguration>;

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

async function run(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noDuplicatedFiles;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }
    return findDuplicateIssues(input.bundles, input.perPackageSettings, globalConfiguration);
}

export const noDuplicatedFilesRule: CheckRuleDefinition<
    typeof ruleName,
    GlobalConfiguration,
    PerPackageConfiguration
> = {
    name: ruleName,
    globalSchema: pathAllowListGlobalSchema,
    perPackageSchema: pathAllowListPerPackageSchema,
    run
};
