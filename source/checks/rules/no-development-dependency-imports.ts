import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    type CheckRuleDefinition,
    emptyPerPackageSchema,
    enabledOnlyGlobalSchema,
    type RulePackageConfiguration,
    type RuleRunInput
} from '../rule.ts';

type RuleName = 'noDevelopmentDependencyImports';
const ruleName: RuleName = 'noDevelopmentDependencyImports';

type GlobalConfiguration = Readonly<z.infer<typeof enabledOnlyGlobalSchema>>;
type PerPackageConfiguration = Readonly<z.infer<typeof emptyPerPackageSchema>>;
type RunInput = RuleRunInput<typeof ruleName, GlobalConfiguration, PerPackageConfiguration>;

function findLeakedDevelopmentDependencies(
    bundle: AnalyzedBundle,
    packageConfiguration: RulePackageConfiguration | undefined
): readonly string[] {
    const mainPackageManifest = packageConfiguration?.mainPackageManifest;
    if (mainPackageManifest === undefined) {
        return [];
    }
    const runtimeDependencyNames = new Set([
        ...Object.keys(mainPackageManifest.dependencies ?? {}),
        ...Object.keys(mainPackageManifest.peerDependencies ?? {})
    ]);
    const developmentDependencyNames = new Set(Object.keys(mainPackageManifest.devDependencies ?? {}));

    return Array
        .from(bundle.externalDependencies.keys())
        .filter(function (name) {
            return developmentDependencyNames.has(name) && !runtimeDependencyNames.has(name);
        })
        .map(function (name) {
            const reason = 'is only declared in devDependencies of the main package.json';
            return `Package "${bundle.name}" imports "${name}" which ${reason}`;
        });
}

async function run(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noDevelopmentDependencyImports;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(function (bundle) {
        return findLeakedDevelopmentDependencies(bundle, input.packageConfigurations?.[bundle.name]);
    });
}

export const noDevelopmentDependencyImportsRule: CheckRuleDefinition<
    typeof ruleName,
    GlobalConfiguration,
    PerPackageConfiguration
> = {
    name: ruleName,
    globalSchema: enabledOnlyGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    run
};
