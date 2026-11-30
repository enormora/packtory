import { expect, test } from 'tstyche';
import type { Events } from './progress-broadcaster.ts';

test('an already-published done event cannot claim it staged or published a release', function () {
    type Done = Events['done'];
    type AlreadyPublished = Extract<Done, { readonly status: 'already-published'; }>;

    expect<AlreadyPublished['publication']['type']>().type.toBe<'none'>();
    expect<Done>().type.not.toBeAssignableFrom<{
        readonly packageName: 'package-a';
        readonly version: '1.0.0';
        readonly status: 'already-published';
        readonly publication: { readonly type: 'staged'; readonly stageIdentifier: 'stage-a'; };
    }>();
});

test('file elimination events carry output size only for transformed files', function () {
    type Decision = Events['eliminationCompleted']['perBundle'][number]['files'][number];
    type Eliminated = Extract<Decision, { readonly decision: 'eliminated'; }>;
    type Kept = Extract<Decision, { readonly decision: 'kept'; }>;
    type Transformed = Extract<Decision, { readonly decision: 'transformed'; }>;

    expect<Eliminated['outputBytes']>().type.toBe<undefined>();
    expect<Kept['outputBytes']>().type.toBe<undefined>();
    expect<Transformed['outputBytes']>().type.toBe<number>();
});
