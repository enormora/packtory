import { expect, test } from 'tstyche';
import type { DirectoryEntry } from './file-manager.ts';

test('a directory entry cannot also be a symbolic link', function () {
    expect<DirectoryEntry>().type.not.toBeAssignableFrom<{
        readonly name: string;
        readonly isDirectory: true;
        readonly isSymbolicLink: true;
    }>();
});
