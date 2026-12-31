type NpmRegistryAddress = 'https://registry.npmjs.org/';

export const npmRegistryAddress: NpmRegistryAddress = 'https://registry.npmjs.org/';

export function isNpmRegistry(registryAddress: string | undefined): boolean {
    const resolvedRegistryAddress = new URL(registryAddress ?? npmRegistryAddress);
    return resolvedRegistryAddress.href === npmRegistryAddress;
}
