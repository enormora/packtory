import type { ZodMiniType } from 'zod/mini';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';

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

export type PublishedCheckPackage = {
    readonly bundle: AnalyzedBundle;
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
