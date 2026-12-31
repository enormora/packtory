import { z } from 'zod/mini';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { CheckRuleDefinition, RuleRunInput } from '../rule.ts';

type RuleName = 'maximumBundleSize';
const ruleName: RuleName = 'maximumBundleSize';

const byteLimitSchema = z.number().check(z.int(), z.nonnegative());

type PerPackageShape = { readonly bytes: z.ZodMiniOptional<typeof byteLimitSchema>; };
type GlobalShape = PerPackageShape & { readonly enabled: z.ZodMiniBoolean<boolean>; };

const globalSchema: z.ZodMiniObject<GlobalShape, z.core.$strict> = z.strictObject({
    enabled: z.boolean(),
    bytes: z.optional(byteLimitSchema)
});

const perPackageSchema: z.ZodMiniObject<PerPackageShape, z.core.$strict> = z.strictObject({
    bytes: z.optional(byteLimitSchema)
});

type GlobalConfiguration = Readonly<z.infer<typeof globalSchema>>;
type PerPackageConfiguration = Readonly<z.infer<typeof perPackageSchema>>;
type RunInput = RuleRunInput<typeof ruleName, GlobalConfiguration, PerPackageConfiguration>;

function bundleSizeBytes(bundle: AnalyzedBundle): number {
    let total = 0;
    for (const resource of bundle.contents) {
        total += Buffer.byteLength(resource.fileDescription.content);
    }
    return total;
}

function checkBundle(bundle: AnalyzedBundle, threshold: number | undefined): readonly string[] {
    if (threshold === undefined) {
        return [];
    }
    const size = bundleSizeBytes(bundle);
    if (size <= threshold) {
        return [];
    }
    return [ `Package "${bundle.name}" exceeds the maximum bundle size: ${size} bytes (limit: ${threshold} bytes)` ];
}

async function run(input: RunInput): Promise<readonly string[]> {
    const globalConfiguration = input.settings?.maximumBundleSize;
    if (globalConfiguration?.enabled !== true) {
        return [];
    }

    return input.bundles.flatMap(function (bundle) {
        const override = input.perPackageSettings.get(bundle.name)?.maximumBundleSize?.bytes;
        return checkBundle(bundle, override ?? globalConfiguration.bytes);
    });
}

export const maximumBundleSizeRule: CheckRuleDefinition<
    typeof ruleName,
    GlobalConfiguration,
    PerPackageConfiguration
> = {
    name: ruleName,
    globalSchema,
    perPackageSchema,
    run
};
