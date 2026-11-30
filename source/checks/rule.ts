import { z, type ZodMiniType } from 'zod/mini';
import { nonEmptyStringSchema } from '../configuration/base-validations.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { ManifestSurface } from '../package-surface/manifest-surface.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';

export const enabledOnlyGlobalSchema = z.strictObject({ enabled: z.boolean() });
export const emptyPerPackageSchema = z.strictObject({});

const pathAllowListShape = {
    allowList: z.optional(z.readonly(z.array(nonEmptyStringSchema)))
};

export const pathAllowListGlobalSchema = z.strictObject({
    enabled: z.boolean(),
    ...pathAllowListShape
});

export const pathAllowListPerPackageSchema = z.strictObject(pathAllowListShape);

type RuleGlobalConfiguration = {
    readonly enabled: boolean;
};

type MainPackageManifestShape = {
    readonly dependencies?: Readonly<Record<string, string>> | undefined;
    readonly devDependencies?: Readonly<Record<string, string>> | undefined;
    readonly peerDependencies?: Readonly<Record<string, string>> | undefined;
};

export type RulePackageConfiguration = {
    readonly bundleDependencies?: readonly string[] | undefined;
    readonly bundlePeerDependencies?: readonly string[] | undefined;
    readonly mainPackageManifest?: MainPackageManifestShape | undefined;
};

type RuleSettings<TName extends string, TGlobal extends RuleGlobalConfiguration> = Partial<
    Readonly<Record<TName, TGlobal | undefined>>
>;

export type RuleRunInput<TName extends string, TGlobal extends RuleGlobalConfiguration, TPerPackage> = {
    readonly bundles: readonly AnalyzedBundle[];
    readonly settings: RuleSettings<TName, TGlobal> | undefined;
    readonly perPackageSettings: ReadonlyMap<
        string,
        Readonly<Partial<Readonly<Record<TName, TPerPackage | undefined>>>> | undefined
    >;
    readonly packageConfigurations?: Readonly<Record<string, RulePackageConfiguration>>;
};

export type CheckRuleDefinition<TName extends string, TGlobal extends RuleGlobalConfiguration, TPerPackage> = {
    readonly name: TName;
    readonly globalSchema: ZodMiniType<TGlobal>;
    readonly perPackageSchema: ZodMiniType<TPerPackage>;
    readonly requiresPublishedPackages?: never;
    readonly run: (input: RuleRunInput<TName, TGlobal, TPerPackage>) => Promise<readonly string[]>;
};

export type PublishedCheckPackage = {
    readonly bundle: AnalyzedBundle;
    readonly manifestSurface: ManifestSurface;
    readonly publishedPackage: PublishedPackageWithManifest;
    readonly sourceFolder: string;
};

export type PublishedRuleRunInput<TName extends string, TGlobal extends RuleGlobalConfiguration> = {
    readonly packages: ReadonlyMap<string, PublishedCheckPackage>;
    readonly settings: RuleSettings<TName, TGlobal> | undefined;
};

export type PublishedCheckRuleDefinition<
    TName extends string,
    TGlobal extends RuleGlobalConfiguration,
    TPerPackage
> = {
    readonly name: TName;
    readonly globalSchema: ZodMiniType<TGlobal>;
    readonly perPackageSchema: ZodMiniType<TPerPackage>;
    readonly requiresPublishedPackages: true;
    readonly run: (input: PublishedRuleRunInput<TName, TGlobal>) => Promise<readonly string[]>;
};
