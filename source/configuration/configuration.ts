import { indexBy } from 'remeda';
import type { PackageSurface } from '../package-surface/surface.ts';
import type {
    ChecksSettings as ChecksSettingsBase,
    PackageChecksSettings as PackageChecksSettingsBase
} from './checks-schema.ts';
import type { MainPackageManifest } from './package-manifest.ts';
import type { PackageEntrySettings, ParsedPackageEntrySettings } from './package-entry-settings.ts';
import type { OptionalPackageSettings } from './optional-package-settings-schema.ts';
import type { VersioningSettings } from './versioning-settings.ts';
import type { ChangelogSettings } from './changelog-settings.ts';
import type { RegistrySettings } from './registry-settings.ts';

export type ChecksSettings = ChecksSettingsBase;
export type PackageChecksSettings = PackageChecksSettingsBase;
type CommonPackageSettings = OptionalPackageSettings & {
    readonly sourcesFolder?: string | undefined;
    readonly mainPackageManifest?: MainPackageManifest | undefined;
};

type PackageConfigurationBase = CommonPackageSettings & {
    readonly name: string;
    readonly exportPackageManifest?: true | undefined;
    readonly versioning?: VersioningSettings | undefined;
    readonly bundleDependencies?: readonly string[] | undefined;
    readonly bundlePeerDependencies?: readonly string[] | undefined;
    readonly checks?: PackageChecksSettings | undefined;
};

type LegacyEntrySettings = Pick<ParsedPackageEntrySettings, 'defaultModuleRoot' | 'packageInterface'> & {
    readonly roots: NonNullable<ParsedPackageEntrySettings['roots']>;
};

export type ParsedLegacyPackageConfiguration = LegacyEntrySettings & PackageConfigurationBase;

export type ParsedPackageConfiguration = PackageConfigurationBase & ParsedPackageEntrySettings;

type ImplicitPackageRootSettings = {
    readonly roots: LegacyEntrySettings['roots'];
    readonly defaultModuleRoot?: string | undefined;
    readonly packageInterface?: undefined;
};

type ExplicitPackageRootSettings = {
    readonly roots: LegacyEntrySettings['roots'];
    readonly defaultModuleRoot?: undefined;
    readonly packageInterface: NonNullable<LegacyEntrySettings['packageInterface']>;
};

type LegacyPackageRootSettings = ExplicitPackageRootSettings | ImplicitPackageRootSettings;
export type PackageConfiguration = LegacyPackageRootSettings & PackageConfigurationBase;

type AuthoredLegacyLayout = LegacyPackageRootSettings & {
    readonly publicEntries?: never;
    readonly privateEntries?: never;
};

export type AuthoredPackageLayout = AuthoredLegacyLayout | PackageEntrySettings;

export type BuildSourceSettings = {
    readonly sourcesFolder: string;
    readonly mainPackageManifest: MainPackageManifest;
};

export type PackageSourceConfiguration = BuildSourceSettings & {
    readonly packageConfiguration: ParsedPackageConfiguration;
};

export type PackageWithPublishSettings<TPackage> = TPackage & {
    readonly publishSettings: NonNullable<PackageConfiguration['publishSettings']>;
};

type FilesOnlySurface = Extract<PackageSurface, { readonly mode: 'files'; }>;

type ConfiguredRoots = {
    readonly roots: PackageConfiguration['roots'];
    readonly surface: Exclude<PackageSurface, FilesOnlySurface>;
};

type FilesOnlyRoots = {
    readonly roots: Readonly<Record<string, never>>;
    readonly surface: FilesOnlySurface;
};

type ScheduledSourceSettings = BuildSourceSettings & PackageConfigurationBase & {
    readonly defaultModuleRoot?: never;
    readonly packageInterface?: never;
};

export type PackageRootLayout = ConfiguredRoots | FilesOnlyRoots;
export type PackageBeforeScheduling = PackageRootLayout & PackageWithPublishSettings<ScheduledSourceSettings>;

export type PackageForBuild = PackageBeforeScheduling & {
    readonly bundleDependencies: readonly string[];
    readonly bundlePeerDependencies: readonly string[];
    readonly bundleDependencyClosureNames: readonly string[];
};

export type PackageConfigurationsByName = Readonly<Record<string, PackageConfiguration>>;

export type PacktoryConfigurationSettings = {
    readonly changelog?: ChangelogSettings | undefined;
    readonly checks?: ChecksSettings | undefined;
    readonly commonPackageSettings?: CommonPackageSettings | undefined;
};

export type ParsedPacktoryConfiguration = PacktoryConfigurationSettings & {
    readonly packages: readonly ParsedPackageConfiguration[];
};

export type PacktoryConfigurationWithoutRegistry = PacktoryConfigurationSettings & {
    readonly packages: readonly PackageConfiguration[];
};

export type PacktoryConfiguration = PacktoryConfigurationWithoutRegistry & {
    readonly registrySettings?: RegistrySettings | undefined;
};

type AuthoredPackageConfiguration = AuthoredPackageLayout & PackageConfigurationBase;

export type PacktoryConfigurationInput = PacktoryConfigurationSettings & {
    readonly packages: readonly AuthoredPackageConfiguration[];
    readonly registrySettings?: RegistrySettings | undefined;
};

export function packageListToRecord<TPackage extends { readonly name: string; }>(
    packages: readonly TPackage[]
): Readonly<Record<string, TPackage>> {
    return indexBy(packages, function (packageConfiguration) {
        return packageConfiguration.name;
    });
}
