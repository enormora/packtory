import fileSystem from 'node:fs';
import path from 'node:path';
import { createFileManager } from '../file-manager/node-file-manager.ts';

export async function readSourceMapFixture(name: 'empty-module-link' | 'repeated-effect'): Promise<string> {
    const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });
    return fileManager.readFile(path.join(import.meta.dirname, 'fixtures', `${name}.js.map`));
}
