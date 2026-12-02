import path from 'node:path';
import fileSystem from 'node:fs';
import { z } from 'zod/mini';
import { mainPackageManifestSchema } from '../source/configuration/main-package-manifest-schema.ts';
import type { MainPackageManifest } from '../source/configuration/package-manifest.ts';

export async function loadPackageManifest(baseDirectory: string): Promise<MainPackageManifest> {
    const fileContent = await fileSystem.promises.readFile(path.join(baseDirectory, 'package.json'), 'utf8');
    return z.parse(mainPackageManifestSchema, JSON.parse(fileContent));
}
