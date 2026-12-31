import type {
    AbstractValue,
    Allocation
} from './abstract-value.ts';
import type { ValueIdentity } from './value-identity.ts';
import { alternativesOf } from './value-alternatives.ts';
import { addRecord, addSingleValue, type Fingerprinting, type IdentityNumbering } from './value-fingerprint.ts';

export type InputFingerprint = { readonly key: string; readonly identities: readonly ValueIdentity[]; };

const maximumIdentities = 256;

export function createIdentityNumbering(): IdentityNumbering {
    const numbers = new WeakMap<WeakKey, number>();
    const count = { next: 0 };
    return function (identity) {
        const known = numbers.get(identity) ?? count.next;
        numbers.set(identity, known);
        count.next = Math.max(count.next, known + 1);
        return known;
    };
}

type FingerprintCollection = Fingerprinting & { readonly fingerprint: () => InputFingerprint | undefined; };

function createFingerprinting(fresh: Allocation, number: IdentityNumbering): FingerprintCollection {
    const tokens: string[] = [];
    const identities: ValueIdentity[] = [];
    const visited = new Map<ValueIdentity['identity'], number>();
    function remember(identity: ValueIdentity): void {
        visited.set(identity.identity, identities.length);
        identities.push(identity);
        tokens.push('visit');
    }
    const fingerprinting: FingerprintCollection = {
        fresh,
        number,
        add(token) {
            tokens.push(token);
        },
        visit(identity) {
            const known = visited.get(identity.identity);
            if (known !== undefined) {
                tokens.push(`#${known}`);
                return false;
            }
            remember(identity);
            return true;
        },
        addValue(value) {
            if (value === undefined) {
                tokens.push('absent');
                return;
            }
            const alternatives = alternativesOf(value);
            tokens.push(`values:${alternatives.length}`);
            for (const alternative of alternatives) {
                addSingleValue(alternative, fingerprinting);
            }
        },
        addRecord(record) {
            addRecord(record, fingerprinting);
        },
        fingerprint() {
            return identities.length > maximumIdentities ? undefined : { key: tokens.join('\0'), identities };
        }
    };
    return fingerprinting;
}

export function fingerprintInputs(
    values: readonly (AbstractValue | undefined)[],
    fresh: Allocation,
    number: IdentityNumbering
): InputFingerprint | undefined {
    const fingerprinting = createFingerprinting(fresh, number);
    for (const value of values) {
        fingerprinting.addValue(value);
    }
    return fingerprinting.fingerprint();
}
