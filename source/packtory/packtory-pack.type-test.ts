import { expect, test } from 'tstyche';
import type { PackAllSuccess, PackPackageFailure } from './packtory-results.ts';

type MissingPeers = Extract<PackPackageFailure, { readonly type: 'peer-dependencies-unsatisfied'; }>;

test('a missing-peer failure identifies at least one unsatisfied requirement', function () {
    expect<MissingPeers['items']>().type.not.toBeAssignableFrom<readonly []>();
    expect<MissingPeers['items'][0]>().type.not.toBeAssignableFrom<undefined>();
});

test('successful batch packing always identifies a packed package', function () {
    expect<PackAllSuccess['packageNames']>().type.not.toBeAssignableFrom<readonly []>();
    expect<PackAllSuccess['packageNames'][0]>().type.toBe<string>();
});
