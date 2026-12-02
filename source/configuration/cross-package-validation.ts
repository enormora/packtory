import type { PackageConfiguration } from './configuration.ts';

export function validateDuplicatePackages(packages: readonly Pick<PackageConfiguration, 'name'>[]): readonly string[] {
    const knownPackageNames = new Set<string>();
    const issues: string[] = [];

    packages.forEach(function (packageConfiguration) {
        if (knownPackageNames.has(packageConfiguration.name)) {
            issues.push(`Duplicate package definition with the name "${packageConfiguration.name}"`);
        }
        knownPackageNames.add(packageConfiguration.name);
    });

    return issues;
}
