import { checkBundleSize } from './maximum-bundle-size.ts';
import { checkDevelopmentDependencyImports } from './no-development-dependency-imports.ts';
import { checkDuplicatedFiles } from './no-duplicated-files.ts';
import { checkSideEffects } from './no-side-effects.ts';
import { checkUnusedBundleDependencies } from './no-unused-bundle-dependencies.ts';
import { checkRequiredFiles } from './required-files.ts';
import { checkUniqueTargetPaths } from './unique-target-paths.ts';
import { checkRuleSchemas } from './rule-schemas.ts';
import { createPublishedRules, type PublishedCheckRuleDependencies } from './published-rules.ts';

export type CheckRuleDependencies = PublishedCheckRuleDependencies;

type CheckSchemaRegistry = typeof checkRuleSchemas;
type BundleRule<Name extends keyof CheckSchemaRegistry, Run> = CheckSchemaRegistry[Name] & {
    readonly requiresPublishedPackages?: never;
    readonly run: Run;
};
type PublishedRules = ReturnType<typeof createPublishedRules>;

export type AllCheckRules = readonly [
    PublishedRules['typeScriptIntegrity'],
    BundleRule<'noDuplicatedFiles', typeof checkDuplicatedFiles>,
    BundleRule<'requiredFiles', typeof checkRequiredFiles>,
    BundleRule<'maximumBundleSize', typeof checkBundleSize>,
    BundleRule<'noUnusedBundleDependencies', typeof checkUnusedBundleDependencies>,
    BundleRule<'noDevelopmentDependencyImports', typeof checkDevelopmentDependencyImports>,
    BundleRule<'uniqueTargetPaths', typeof checkUniqueTargetPaths>,
    BundleRule<'noSideEffects', typeof checkSideEffects>,
    PublishedRules['noUnexposedExecutables'],
    PublishedRules['nodeEngineCompatibility']
];

export function createAllRules(dependencies: CheckRuleDependencies): AllCheckRules {
    const published = createPublishedRules(dependencies);
    return [
        published.typeScriptIntegrity,
        { ...checkRuleSchemas.noDuplicatedFiles, run: checkDuplicatedFiles },
        { ...checkRuleSchemas.requiredFiles, run: checkRequiredFiles },
        { ...checkRuleSchemas.maximumBundleSize, run: checkBundleSize },
        { ...checkRuleSchemas.noUnusedBundleDependencies, run: checkUnusedBundleDependencies },
        { ...checkRuleSchemas.noDevelopmentDependencyImports, run: checkDevelopmentDependencyImports },
        { ...checkRuleSchemas.uniqueTargetPaths, run: checkUniqueTargetPaths },
        { ...checkRuleSchemas.noSideEffects, run: checkSideEffects },
        published.noUnexposedExecutables,
        published.nodeEngineCompatibility
    ];
}
