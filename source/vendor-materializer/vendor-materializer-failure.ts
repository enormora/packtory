export const vendorMaterializerFailureType = {
    dependencyNotFound: 'dependency-not-found',
    invalidDependencyName: 'invalid-dependency-name',
    symlinkTargetOutsidePackage: 'symlink-target-outside-package'
} as const;

export type SymlinkTargetOutsidePackageFailure = {
    readonly type: typeof vendorMaterializerFailureType.symlinkTargetOutsidePackage;
    readonly packageName: string;
    readonly entryRelativePath: string;
    readonly resolvedTargetPath: string;
};
export type InvalidDependencyNameFailure = {
    readonly type: typeof vendorMaterializerFailureType.invalidDependencyName;
    readonly sourcePackageName: string | undefined;
    readonly invalidDependencyName: string;
};

type DependencyNotFoundFailure = {
    readonly type: typeof vendorMaterializerFailureType.dependencyNotFound;
    readonly sourcePackageName: string | undefined;
    readonly dependencyName: string;
};

type VendorMaterializerFailures = readonly [
    DependencyNotFoundFailure,
    InvalidDependencyNameFailure,
    SymlinkTargetOutsidePackageFailure
];

export type VendorMaterializerFailure = VendorMaterializerFailures[number];
