import type { z } from 'zod/mini';
import { bundledDependencyGroups } from '../../common/bundled-dependency-groups.ts';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { RulePackageConfiguration, RuleRunInput } from '../rule.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['noUnusedBundleDependencies'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type PerPackageConfiguration = Readonly<z.infer<RuleSchemas['perPackageSchema']>>;
type RunInput = RuleRunInput<RuleName, GlobalConfiguration, PerPackageConfiguration>;
function checkBundle(
    bundle: AnalyzedBundle,
    packageConfiguration: RulePackageConfiguration | undefined
): readonly string[] {
    const issues: string[] = [];

    for (const group of bundledDependencyGroups()) {
        const declaredDependencies = packageConfiguration?.[group.propertyName] ?? [];
        for (const dependencyName of declaredDependencies) {
            if (!bundle.linkedBundleDependencies.has(dependencyName)) {
                issues.push(
                    `Unused ${group.unusedLabel} dependency "${dependencyName}" declared by package "${bundle.name}"`
                );
            }
        }
    }

    return issues;
}

export async function checkUnusedBundleDependencies(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noUnusedBundleDependencies;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(function (bundle) {
        return checkBundle(bundle, input.packageConfigurations?.[bundle.name]);
    });
}
