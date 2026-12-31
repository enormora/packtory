export const npmRegistryAddress = 'https://registry.npmjs.org/';

export function isNpmRegistry(registryAddress: string | undefined): boolean {
    const resolvedRegistryAddress = new URL(registryAddress ?? npmRegistryAddress);
    return resolvedRegistryAddress.href === npmRegistryAddress;
}
