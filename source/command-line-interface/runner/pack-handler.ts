import {
    type Packtory,
    type PackOutcome,
    type PackFailure,
    checksErrorType,
    packPackageFailureType
} from '../../packtory/packtory-results.ts';
import { configurationErrorType, partialFailureType } from '../../packtory/operation-failures.ts';
import type { ConfigurationLoader } from '../configuration-loader.ts';
import type { TerminalSpinnerRenderer } from '../spinner/terminal-spinner-renderer.ts';
import { getErrorSymbol, getSuccessSymbol } from './runner-symbols.ts';
import { formatTerminalErrorBullet, formatTerminalErrorTraceBullet } from './terminal-error-chain.ts';

type Logger = (message: string) => void;

type PackFlags = {
    readonly all: boolean;
    readonly packageName: string | undefined;
    readonly format: 'folder' | 'tar' | 'zip';
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
    readonly trace: boolean;
};
type PartialPackFailure = Extract<PackFailure, { readonly type: typeof partialFailureType; }>;
type PeerDependenciesUnsatisfiedPackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.peerDependenciesUnsatisfied; }
>;
type VendorSymlinkOutsidePackagePackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.vendorSymlinkTargetOutsidePackage; }
>;
type VendorInvalidDependencyNamePackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.vendorInvalidDependencyName; }
>;
type VendorDependencyNotFoundPackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.vendorDependencyNotFound; }
>;
type BundleDependenciesUnsupportedPackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.bundleDependenciesUnsupported; }
>;
type PackageNotFoundPackFailure = Extract<
    PackFailure,
    { readonly type: typeof packPackageFailureType.packageNotFound; }
>;
type PackageNamePackFailure = BundleDependenciesUnsupportedPackFailure | PackageNotFoundPackFailure;
type OutputPathPackFailures = readonly [
    Extract<PackFailure, { readonly type: typeof packPackageFailureType.outputFolderExists; }>,
    Extract<PackFailure, { readonly type: typeof packPackageFailureType.outputRootNotDirectory; }>,
    Extract<PackFailure, { readonly type: typeof packPackageFailureType.unsafeOutputFolder; }>
];
type OutputPathPackFailure = OutputPathPackFailures[number];
type IssuePackFailure = Extract<
    PackFailure,
    {
        readonly type: typeof checksErrorType | typeof configurationErrorType;
    }
>;
type PackageFailure = Exclude<PackFailure, IssuePackFailure | PartialPackFailure>;
type VendorPackFailure =
    VendorDependencyNotFoundPackFailure |
    VendorInvalidDependencyNamePackFailure |
    VendorSymlinkOutsidePackagePackFailure;

export type PackHandlerDependencies = {
    readonly log: Logger;
    readonly packtory: Pick<Packtory, 'packAllPackages' | 'packPackage'>;
    readonly spinnerRenderer: Pick<TerminalSpinnerRenderer, 'stopAll'>;
    readonly configurationLoader: ConfigurationLoader;
    readonly flags: PackFlags;
};

const allPackMode = { type: 'all' } as const;
type AllPackMode = typeof allPackMode;
type InvalidPackMode = { readonly type: 'invalid'; readonly message: string; };
type SinglePackMode = { readonly type: 'single'; readonly packageName: string; };
type PackMode = AllPackMode | InvalidPackMode | SinglePackMode;

function formatIssueList(prefix: string, issues: readonly string[]): string {
    const issueCount = `${issues.length} issue(s)`;
    return `${getErrorSymbol()} ${prefix}, there are ${issueCount}\n\n- ${issues.join('\n- ')}`;
}

function formatBulletedLines(header: string, details: readonly string[]): string {
    return [ header, ...details ].join('\n');
}

function formatPartialResolveFailure(error: PartialPackFailure, trace: boolean): string {
    return formatBulletedLines(
        `${getErrorSymbol()} ${error.error.failures.length} package(s) failed to resolve`,
        error.error.failures.map(trace ? formatTerminalErrorTraceBullet : formatTerminalErrorBullet)
    );
}

function formatPeerFailure(error: PeerDependenciesUnsatisfiedPackFailure): string {
    return formatBulletedLines(
        `${getErrorSymbol()} Pack of "${error.packageName}" is missing ${error.items.length} peer dependency(ies)`,
        error.items.map(function (item) {
            return `- "${item.packageName}" needs peer "${item.peer}"`;
        })
    );
}

function formatInvalidPackMode(message: string): string {
    return `${getErrorSymbol()} ${message}`;
}

function formatOutputPathFailure(error: OutputPathPackFailure): string {
    if (error.type === packPackageFailureType.outputRootNotDirectory) {
        return `${getErrorSymbol()} Pack output root "${error.outputPath}" exists but is not a directory`;
    }
    if (error.type === packPackageFailureType.unsafeOutputFolder) {
        return `${getErrorSymbol()} Package "${error.packageName}" cannot be packed safely to "${error.outputPath}"`;
    }
    return `${getErrorSymbol()} Pack output folder "${error.outputPath}" for "${error.packageName}" already exists`;
}

function formatVendorSymlinkOutsidePackageFailure(
    error: VendorSymlinkOutsidePackagePackFailure
): string {
    const reason = 'rejected a vendored dependency with a symlink that escapes its package directory';
    const header = `${getErrorSymbol()} Pack of "${error.packageName}" ${reason}`;
    const target = `which resolves to "${error.resolvedTargetPath}"`;
    const details = `- "${error.vendoredPackageName}" contains "${error.entryRelativePath}" ${target}`;
    return `${header}\n${details}`;
}

function formatVendorInvalidDependencyNameFailure(
    error: VendorInvalidDependencyNamePackFailure
): string {
    const reason = 'rejected a vendored package.json with an invalid dependency name';
    const header = `${getErrorSymbol()} Pack of "${error.packageName}" ${reason}`;
    const sourceLabel = error.sourcePackageName === undefined
        ? 'the configured external set'
        : `"${error.sourcePackageName}"`;
    const tail = 'which is not a valid npm package name';
    const details = `- ${sourceLabel} declares dependency "${error.invalidDependencyName}" ${tail}`;
    return `${header}\n${details}`;
}

function formatVendorDependencyNotFoundFailure(error: VendorDependencyNotFoundPackFailure): string {
    const reason = 'could not find a required vendored dependency';
    const header = `${getErrorSymbol()} Pack of "${error.packageName}" ${reason}`;
    if (error.sourcePackageName === undefined) {
        return `${header}\n- runtime imports need "${error.dependencyName}"`;
    }
    const sourceLabel = `"${error.sourcePackageName}"`;
    const details = `- ${sourceLabel} needs "${error.dependencyName}"`;
    return `${header}\n${details}`;
}

function packageNameFailureSuffix(error: PackageNamePackFailure): string {
    if (error.type === packPackageFailureType.bundleDependenciesUnsupported) {
        return 'declares bundleDependencies which pack does not yet support without --vendor-dependencies';
    }
    return 'is not declared in the packtory configuration';
}

function formatPackageNameFailure(error: PackageNamePackFailure): string {
    return `${getErrorSymbol()} Package "${error.packageName}" ${packageNameFailureSuffix(error)}`;
}

function isIssueFailure(error: PackFailure): error is IssuePackFailure {
    return error.type === configurationErrorType || error.type === checksErrorType;
}

function formatVendorFailure(error: VendorPackFailure): string {
    if (error.type === packPackageFailureType.vendorDependencyNotFound) {
        return formatVendorDependencyNotFoundFailure(error);
    }
    return error.type === packPackageFailureType.vendorInvalidDependencyName
        ? formatVendorInvalidDependencyNameFailure(error)
        : formatVendorSymlinkOutsidePackageFailure(error);
}

function isPackageNameFailure(error: PackageFailure): error is PackageNamePackFailure {
    return error.type === packPackageFailureType.bundleDependenciesUnsupported ||
        error.type === packPackageFailureType.packageNotFound;
}

function isOutputPathFailure(error: PackageFailure): error is OutputPathPackFailure {
    return error.type === packPackageFailureType.outputFolderExists ||
        error.type === packPackageFailureType.outputRootNotDirectory ||
        error.type === packPackageFailureType.unsafeOutputFolder;
}

function formatPackageFailure(error: PackageFailure): string {
    if (isPackageNameFailure(error)) {
        return formatPackageNameFailure(error);
    }
    if (isOutputPathFailure(error)) {
        return formatOutputPathFailure(error);
    }
    return error.type === packPackageFailureType.peerDependenciesUnsatisfied
        ? formatPeerFailure(error)
        : formatVendorFailure(error);
}

function formatPackFailure(error: PackFailure, trace: boolean): string {
    if (isIssueFailure(error)) {
        const issuePrefixByType = {
            [configurationErrorType]: 'The provided config is invalid',
            [checksErrorType]: 'Checks failed'
        } as const;
        return formatIssueList(issuePrefixByType[error.type], error.issues);
    }

    if (error.type === partialFailureType) {
        return formatPartialResolveFailure(error, trace);
    }

    return formatPackageFailure(error);
}

function reportOutcome(log: Logger, outcome: PackOutcome, flags: PackFlags, packageName: string): number {
    if (outcome.result.isErr) {
        log(formatPackFailure(outcome.result.error, flags.trace));
        return 1;
    }
    log(`${getSuccessSymbol()} Packed "${packageName}" as ${flags.format} to ${flags.outputPath}`);
    return 0;
}

function reportAllOutcome(
    log: Logger,
    outcome: Awaited<ReturnType<Packtory['packAllPackages']>>,
    flags: PackFlags
): number {
    if (outcome.result.isErr) {
        log(formatPackFailure(outcome.result.error, flags.trace));
        return 1;
    }
    const packageCount = String(outcome.result.value.packageNames.length);
    log(`${getSuccessSymbol()} Packed ${packageCount} packages as folders to ${flags.outputPath}`);
    return 0;
}

function allPackagesMode(flags: PackFlags): AllPackMode | InvalidPackMode {
    if (flags.packageName !== undefined) {
        return { type: 'invalid', message: 'Pass either --all or <package>, not both' };
    }
    return flags.format === 'folder'
        ? allPackMode
        : { type: 'invalid', message: 'pack --all only supports --format folder' };
}

function packMode(flags: PackFlags): PackMode {
    if (flags.all) {
        return allPackagesMode(flags);
    }
    return flags.packageName === undefined
        ? { type: 'invalid', message: 'Pass <package> or --all' }
        : { type: 'single', packageName: flags.packageName };
}

async function runPackAll(dependencies: PackHandlerDependencies, configuration: unknown): Promise<number> {
    const { log, packtory, flags } = dependencies;
    const outcome = await packtory.packAllPackages(configuration, {
        outputPath: flags.outputPath,
        version: flags.version,
        vendorDependencies: flags.vendorDependencies
    });
    return reportAllOutcome(log, outcome, flags);
}

async function runSinglePack(
    dependencies: PackHandlerDependencies,
    configuration: unknown,
    packageName: string
): Promise<number> {
    const { log, packtory, flags } = dependencies;
    const outcome = await packtory.packPackage(configuration, {
        packageName,
        format: flags.format,
        outputPath: flags.outputPath,
        version: flags.version,
        vendorDependencies: flags.vendorDependencies
    });
    return reportOutcome(log, outcome, flags, packageName);
}

async function runConfiguredPackAll(dependencies: PackHandlerDependencies): Promise<number> {
    const { configurationLoader } = dependencies;
    const configuration = await configurationLoader.load();

    return await runPackAll(dependencies, configuration);
}

async function runConfiguredSinglePack(
    dependencies: PackHandlerDependencies,
    packageName: string
): Promise<number> {
    const configuration = await dependencies.configurationLoader.load();

    return await runSinglePack(dependencies, configuration, packageName);
}

async function runConfiguredPack(
    dependencies: PackHandlerDependencies,
    mode: AllPackMode | SinglePackMode
): Promise<number> {
    if (mode.type === 'all') {
        return await runConfiguredPackAll(dependencies);
    }

    return await runConfiguredSinglePack(dependencies, mode.packageName);
}

export async function runPackHandler(dependencies: PackHandlerDependencies): Promise<number> {
    const { flags, log, spinnerRenderer } = dependencies;
    const mode = packMode(flags);
    if (mode.type === 'invalid') {
        log(formatInvalidPackMode(mode.message));
        return 1;
    }

    try {
        return await runConfiguredPack(dependencies, mode);
    } finally {
        spinnerRenderer.stopAll();
    }
}
