import { Result } from 'true-myth';
import type { NonEmptyTuple } from 'type-fest';
import { bundledDependencyGroups } from '../common/bundled-dependency-groups.ts';
import { isNonEmpty } from '../common/non-empty.ts';
import { packageListToRecord, type PackageConfiguration } from './configuration.ts';
import type { ConfigurationIssues } from './configuration-issues.ts';

type PackageDependencies = Pick<PackageConfiguration, 'bundleDependencies' | 'bundlePeerDependencies' | 'name'>;
type DependencyGroup = ReturnType<typeof bundledDependencyGroups>[number]['propertyName'];

type PackageDependencySource = { readonly packageName: string; };

export type BoundPackageDependencies<TPackage> = {
    readonly configuration: TPackage;
    readonly source: PackageDependencySource;
    readonly dependencies: readonly BoundPackageDependencies<TPackage>[];
    readonly bundleDependencies: readonly BoundPackageDependencies<TPackage>[];
    readonly bundlePeerDependencies: readonly BoundPackageDependencies<TPackage>[];
};

const boundPackageRoster = Symbol('bound package roster');

type BoundPackageRoster<TPackage> = {
    readonly [boundPackageRoster]: true;
    readonly packages: readonly BoundPackageDependencies<TPackage>[];
};

export type PackageDependencyRoster<TPackage> = BoundPackageRoster<TPackage> & {
    readonly packages: NonEmptyTuple<BoundPackageDependencies<TPackage>>;
};

type PackageRegistration<TPackage> = {
    readonly entry: BoundPackageDependencies<TPackage>;
    readonly record: (group: DependencyGroup, dependency: BoundPackageDependencies<TPackage>) => void;
};

function registerPackage<TPackage extends PackageDependencies>(
    configuration: TPackage
): PackageRegistration<TPackage> {
    const dependencies: BoundPackageDependencies<TPackage>[] = [];
    const groups = {
        bundleDependencies: new Array<BoundPackageDependencies<TPackage>>(),
        bundlePeerDependencies: new Array<BoundPackageDependencies<TPackage>>()
    };
    return {
        entry: { configuration, source: { packageName: configuration.name }, dependencies, ...groups },
        record(group, dependency) {
            groups[group].push(dependency);
            dependencies.push(dependency);
        }
    };
}

function recordPackageDependencies<TPackage extends PackageDependencies>(
    registry: ReadonlyMap<string, PackageRegistration<TPackage>>,
    consumer: PackageRegistration<TPackage>
): readonly string[] {
    const { configuration } = consumer.entry;
    const issues: string[] = [];
    for (const group of bundledDependencyGroups()) {
        const names = configuration[group.propertyName] ?? [];
        for (const name of names) {
            const dependency = registry.get(name);
            if (dependency === undefined) {
                issues.push(
                    `${group.missingMessagePrefix} "${name}" referenced in "${configuration.name}" does not exist`
                );
            } else {
                consumer.record(group.propertyName, dependency.entry);
            }
        }
    }
    return issues;
}

export function bindPackageDependencies<TPackage extends PackageDependencies>(
    packageConfigurations: NonEmptyTuple<TPackage>
): Result<PackageDependencyRoster<TPackage>, ConfigurationIssues>;
export function bindPackageDependencies<TPackage extends PackageDependencies>(
    packageConfigurations: readonly TPackage[]
): Result<BoundPackageRoster<TPackage>, ConfigurationIssues>;
export function bindPackageDependencies<TPackage extends PackageDependencies>(
    packageConfigurations: readonly TPackage[]
): Result<BoundPackageRoster<TPackage>, ConfigurationIssues> {
    const packagesByName = packageListToRecord(packageConfigurations);
    const registry = new Map(
        Object.entries(packagesByName).map(function ([ name, configuration ]) {
            return [ name, registerPackage(configuration) ] as const;
        })
    );
    const issues = registry
        .values()
        .flatMap(function (consumer) {
            return recordPackageDependencies(registry, consumer);
        })
        .toArray();
    if (isNonEmpty(issues)) {
        return Result.err(issues);
    }
    return Result.ok({
        [boundPackageRoster]: true,
        packages: registry
            .values()
            .map(function ({ entry }) {
                return entry;
            })
            .toArray()
    });
}

export function validateDependenciesExist(
    packageConfigurations: readonly PackageDependencies[]
): readonly string[] {
    const bound = bindPackageDependencies(packageConfigurations);
    return bound.isErr ? bound.error : [];
}
