import type { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { RulePackageConfiguration, RuleRunInput } from '../rule.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['noDevelopmentDependencyImports'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type PerPackageConfiguration = Readonly<z.infer<RuleSchemas['perPackageSchema']>>;
type RunInput = RuleRunInput<RuleName, GlobalConfiguration, PerPackageConfiguration>;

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

export async function checkDevelopmentDependencyImports(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noDevelopmentDependencyImports;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(function (bundle) {
        return findLeakedDevelopmentDependencies(bundle, input.packageConfigurations?.[bundle.name]);
    });
}
