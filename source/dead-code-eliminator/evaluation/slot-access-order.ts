import type { AllocatedRecord } from './abstract-value.ts';

export type SlotAccessOrder = {
    readonly read: (record: AllocatedRecord, key: string) => void;
    readonly testPresence: () => void;
    readonly enumerate: (record: AllocatedRecord) => void;
    readonly write: (record: AllocatedRecord, key: string, enumerable: boolean) => void;
    readonly writtenFirst: (record: AllocatedRecord, key: string) => boolean;
};

export function createSlotAccessOrder(): SlotAccessOrder {
    const firstAccesses = new Map<AllocatedRecord, Map<string, boolean>>();
    const enumerated = new Set<AllocatedRecord>();
    const pendingRead = new Map<AllocatedRecord, string>();
    function noteFirstAccess(record: AllocatedRecord, key: string, written: boolean): void {
        const accesses = firstAccesses.get(record) ?? new Map<string, boolean>();
        if (!accesses.has(key)) {
            accesses.set(key, written);
        }
        firstAccesses.set(record, accesses);
    }
    function settlePendingRead(): void {
        for (const [ record, key ] of pendingRead) {
            noteFirstAccess(record, key, false);
        }
        pendingRead.clear();
    }
    return {
        read(record, key) {
            settlePendingRead();
            pendingRead.set(record, key);
        },
        testPresence: settlePendingRead,
        enumerate(record) {
            settlePendingRead();
            enumerated.add(record);
        },
        write(record, key, enumerable) {
            if (pendingRead.get(record) !== key) {
                settlePendingRead();
            }
            noteFirstAccess(record, key, !enumerable || !enumerated.has(record));
        },
        writtenFirst(record, key) {
            return firstAccesses.get(record)?.get(key) === true;
        }
    };
}
