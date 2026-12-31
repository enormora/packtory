import path from 'node:path';

export type PackageSpecifier = {
    readonly packageName: string;
    readonly subpath: string;
};

export function isRelativeOrAbsoluteSpecifier(specifier: string): boolean {
    return specifier.startsWith('.') || path.isAbsolute(specifier);
}

function scopedPackageSpecifierFrom(specifier: string): PackageSpecifier | undefined {
    const [ scope, name, ...rest ] = specifier.split('/');
    if (name === undefined) {
        return undefined;
    }
    return {
        packageName: `${scope}/${name}`,
        subpath: rest.length === 0 ? '.' : `./${rest.join('/')}`
    };
}

function unscopedPackageSpecifierFrom(specifier: string): PackageSpecifier {
    const [ packageName = specifier, ...rest ] = specifier.split('/');
    return {
        packageName,
        subpath: rest.length === 0 ? '.' : `./${rest.join('/')}`
    };
}

export function packageSpecifierFrom(specifier: string): PackageSpecifier | undefined {
    if (specifier.startsWith('#')) {
        return undefined;
    }
    return specifier.startsWith('@') ? scopedPackageSpecifierFrom(specifier) : unscopedPackageSpecifierFrom(specifier);
}
