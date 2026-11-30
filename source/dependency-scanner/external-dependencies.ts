import { uniqueBy } from 'remeda';

export type DependencyReference = {
    readonly targetFilePath: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

type DependencySpecifierReference = {
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

export type NamedDependencySpecifierReference = DependencySpecifierReference & {
    readonly name: string;
};

export type ExternalDependency = {
    readonly name: string;
    readonly references: readonly [DependencyReference, ...(readonly DependencyReference[])];
};

export type ExternalDependencies = ReadonlyMap<string, ExternalDependency>;

function referenceIdentity(reference: DependencyReference): string {
    return `${reference.targetFilePath}\0${reference.sourceSpecifier}\0${reference.emittedSpecifier}`;
}

function mergeDependency(dependencyA: ExternalDependency, dependencyB: ExternalDependency): ExternalDependency {
    const references = uniqueBy(
        [ ...dependencyA.references, ...dependencyB.references ] as const,
        referenceIdentity
    );
    return {
        name: dependencyA.name,
        references
    };
}

export function mergeExternalDependencies(
    first: ExternalDependencies,
    remaining: Iterable<ExternalDependencies>
): ExternalDependencies {
    const merged = new Map(first);
    for (const dependencies of remaining) {
        for (const dependency of dependencies.values()) {
            const existing = merged.get(dependency.name);
            if (existing === undefined) {
                merged.set(dependency.name, dependency);
            } else {
                merged.set(existing.name, mergeDependency(existing, dependency));
            }
        }
    }
    return merged;
}

type ReferenceIdentities = Readonly<Pick<Set<string>, 'add' | 'has'>>;

type DependencyCollection = {
    readonly references: readonly [DependencyReference, ...(readonly DependencyReference[])] & {
        readonly push: (reference: DependencyReference) => number;
    };
    readonly seen: ReferenceIdentities;
};

type ExternalDependencyCollector = {
    readonly addReference: (name: string, reference: DependencySpecifierReference, targetFilePath: string) => void;
    readonly addReferences: (references: readonly NamedDependencySpecifierReference[], targetFilePath: string) => void;
    readonly collect: () => ExternalDependencies;
};

export function createExternalDependencyCollector(): ExternalDependencyCollector {
    const collected = new Map<string, DependencyCollection>();

    function addReference(name: string, specifier: DependencySpecifierReference, targetFilePath: string): void {
        const reference = {
            targetFilePath,
            sourceSpecifier: specifier.sourceSpecifier,
            emittedSpecifier: specifier.emittedSpecifier
        };
        const identity = referenceIdentity(reference);
        const existing = collected.get(name);
        if (existing === undefined) {
            collected.set(name, { references: [ reference ], seen: new Set([ identity ]) });
        } else if (!existing.seen.has(identity)) {
            existing.seen.add(identity);
            existing.references.push(reference);
        }
    }

    return {
        addReference,
        addReferences(references, targetFilePath) {
            for (const reference of references) {
                addReference(reference.name, reference, targetFilePath);
            }
        },
        collect() {
            return new Map(
                collected.entries().map(function ([ name, { references } ]) {
                    const [ first, ...remaining ] = references;
                    const dependency: ExternalDependency = { name, references: [ first, ...remaining ] };
                    return [ name, dependency ] as const;
                })
            );
        }
    };
}
