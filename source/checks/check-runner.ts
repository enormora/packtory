import type {
    ChecksSettings,
    PackageChecksSettings,
    PackageConfigurationsByName
} from '../configuration/configuration.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { PublishedCheckPackage } from './rule.ts';
import type { AllCheckRules } from './rules/registry.ts';
import { checkRuleSchemas } from './rules/rule-schemas.ts';

type CheckEnablement = Readonly<
    Partial<Record<keyof typeof checkRuleSchemas, { readonly enabled: boolean; } | undefined>>
>;

export function checksRequirePublishedPackages(settings: CheckEnablement | undefined): boolean {
    return Object.values(checkRuleSchemas).some(function (rule) {
        return Object.hasOwn(rule, 'requiresPublishedPackages') && settings?.[rule.name]?.enabled === true;
    });
}

export type CheckRunnerDependencies = {
    readonly rules: AllCheckRules;
};

type CheckRunnerInput = {
    readonly bundles: readonly AnalyzedBundle[];
    readonly publishedPackages: ReadonlyMap<string, PublishedCheckPackage> | undefined;
    readonly settings: ChecksSettings | undefined;
    readonly perPackageSettings: ReadonlyMap<string, PackageChecksSettings | undefined>;
    readonly packageConfigurations: PackageConfigurationsByName;
};

export type CheckRunner = (input: CheckRunnerInput) => Promise<readonly string[]>;

export function createCheckRunner(dependencies: CheckRunnerDependencies): CheckRunner {
    return async function runChecks(input) {
        const issues = await Promise.all(
            dependencies.rules.map(async function (rule) {
                if (rule.requiresPublishedPackages === true) {
                    return input.publishedPackages === undefined
                        ? []
                        : await rule.run({ packages: input.publishedPackages, settings: input.settings });
                }
                return await rule.run(input);
            })
        );
        return issues.flat();
    };
}
