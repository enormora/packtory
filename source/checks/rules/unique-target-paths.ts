import { groupBy } from 'remeda';
import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { RuleRunInput } from '../rule.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['uniqueTargetPaths'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type PerPackageConfiguration = Readonly<z.infer<RuleSchemas['perPackageSchema']>>;
type RunInput = RuleRunInput<RuleName, GlobalConfiguration, PerPackageConfiguration>;

function findCollidingTargetPaths(bundle: AnalyzedBundle): readonly string[] {
    const sourcesByTarget = groupBy(bundle.contents, function (resource) {
        return resource.fileDescription.targetFilePath;
    });

    return Object.entries(sourcesByTarget).flatMap(function ([ targetFilePath, resources ]) {
        if (resources.length <= 1) {
            return [];
        }
        const sortedSources = resources
            .map(function (resource) {
                return resource.fileDescription.inputFilePath;
            })
            .toSorted(function (left, right) {
                return left.localeCompare(right);
            });
        return `Package "${bundle.name}" maps multiple sources to "${targetFilePath}": ${sortedSources.join(', ')}`;
    });
}

export async function checkUniqueTargetPaths(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.uniqueTargetPaths;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(findCollidingTargetPaths);
}
