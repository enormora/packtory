import { expect, test } from 'tstyche';
import type { PackPackageFailure } from './packtory-results.ts';

type MissingPeers = Extract<PackPackageFailure, { readonly type: 'peer-dependencies-unsatisfied'; }>;

test('a missing-peer failure identifies at least one unsatisfied requirement', function () {
    expect<MissingPeers['items']>().type.not.toBeAssignableFrom<readonly []>();
    expect<MissingPeers['items'][0]>().type.not.toBeAssignableFrom<undefined>();
});
