import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod/mini';
import type { FileManager } from '../file-manager/file-manager.ts';

const packetSchema = z.object({ content: z.string(), digest: z.string() });

export type EliminationStorage = {
    readonly read: () => Promise<unknown>;
    readonly write: (snapshot: unknown) => Promise<boolean>;
};

function digest(content: string): string {
    return createHash('sha256').update(content).digest('hex');
}

function unpack(encoded: string): unknown {
    const packet = z.parse(packetSchema, JSON.parse(encoded));
    if (digest(packet.content) !== packet.digest) {
        return null;
    }
    const snapshot: unknown = JSON.parse(packet.content);
    return snapshot;
}

export function createEliminationStorage(
    folder: string,
    files: Pick<FileManager, 'readFile' | 'writeFile'>
): EliminationStorage {
    const filePath = path.join(folder, 'node_modules/.cache/packtory/elimination-delta-v1.json');
    return {
        async read() {
            try {
                const encoded = await files.readFile(filePath);
                return unpack(encoded);
            } catch {
                return null;
            }
        },
        async write(snapshot) {
            try {
                const content = JSON.stringify(snapshot);
                await files.writeFile(filePath, JSON.stringify({ content, digest: digest(content) }));
                return true;
            } catch {
                return false;
            }
        }
    };
}
