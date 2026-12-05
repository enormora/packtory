import type { z } from 'zod/mini';
import type { AnalyzedBundle, AnalyzedBundleResource } from '../../dead-code-eliminator/analyzed-bundle.ts';
import {
    explicitExecutableTargetPaths,
    type PublishedPackageWithManifest
} from '../../published-package/published-package.ts';
import type { PublishedRuleRunInput } from '../rule.ts';
import type { checkRuleSchemas } from './rule-schemas.ts';

type RuleSchemas = typeof checkRuleSchemas['noUnexposedExecutables'];
type RuleName = RuleSchemas['name'];
type GlobalConfiguration = Readonly<z.infer<RuleSchemas['globalSchema']>>;
type RunInput = PublishedRuleRunInput<RuleName, GlobalConfiguration>;

function reportExecutable(bundleName: string, resource: AnalyzedBundleResource): string {
    const { inputFilePath, targetFilePath } = resource.fileDescription;
    return `Package "${bundleName}" ships executable file "${targetFilePath}" from "${inputFilePath}" ` +
        'that is not exposed through bin';
}

function findUnexposedExecutables(
    bundle: AnalyzedBundle,
    publishedPackage: PublishedPackageWithManifest
): readonly string[] {
    const executableTargets = explicitExecutableTargetPaths(publishedPackage);

    return bundle.contents.flatMap(function (resource) {
        if (!resource.fileDescription.isExecutable || executableTargets.has(resource.fileDescription.targetFilePath)) {
            return [];
        }
        return reportExecutable(bundle.name, resource);
    });
}

export async function checkUnexposedExecutables(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.noUnexposedExecutables;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return Array.from(input.packages.values()).flatMap(function ({ bundle, publishedPackage }) {
        return findUnexposedExecutables(bundle, publishedPackage);
    });
}
