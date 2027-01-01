import { isDeepStrictEqual } from 'node:util';
import { isPlainObject } from 'remeda';
import { compareValues } from '../common/sort-values.ts';

type ManifestField = readonly [name: string, value: unknown];

function isDependencyField(name: string): boolean {
    return [ 'dependencies', 'optionalDependencies', 'peerDependencies' ].includes(name);
}

function separateDependencies([ name, value ]: ManifestField): readonly ManifestField[] {
    if (isDependencyField(name) && isPlainObject(value)) {
        return Object.entries(value).map(function ([ dependencyName, version ]) {
            return [ `${name}.${dependencyName}`, version ];
        });
    }
    return [ [ name, value ] ];
}

function releaseIndependentFields(content: string): ReadonlyMap<string, unknown> {
    const manifest: unknown = JSON.parse(content);
    if (!isPlainObject(manifest)) {
        throw new Error('package.json must contain an object');
    }
    const { version, ...fields } = manifest;
    return new Map(Object.entries(fields).flatMap(separateDependencies));
}

export function changedPackageManifestFields(previousContent: string, currentContent: string): readonly string[] {
    const previousFields = releaseIndependentFields(previousContent);
    const currentFields = releaseIndependentFields(currentContent);
    const names = new Set([ ...previousFields.keys(), ...currentFields.keys() ]);
    return Array
        .from(names)
        .filter(function (name) {
            return !isDeepStrictEqual(previousFields.get(name), currentFields.get(name));
        })
        .toSorted(compareValues);
}
