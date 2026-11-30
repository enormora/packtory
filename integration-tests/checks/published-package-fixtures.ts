export function manifest(packageName: string, fields: Readonly<Record<string, unknown>>): string {
    return JSON.stringify({
        name: packageName,
        version: '0.0.0',
        type: 'module',
        ...fields
    });
}
