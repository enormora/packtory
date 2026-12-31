import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { bundleResource, linkedBundle } from '../test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import type { EliminationInput } from './analyzed-bundle.ts';
import { createDeadCodeEliminator, type InspectableDeadCodeEliminator } from './eliminator.ts';
import type { DeadCodeEliminationTrace } from './trace.ts';

function assetInput(packageName: string, content: string): EliminationInput {
    return inputForBundle(linkedBundle({
        name: packageName,
        contents: [ { ...bundleResource('/source/notes.txt', { content }), isSubstituted: false } ]
    }));
}

type ObservedEliminator = {
    readonly emit: SinonSpy;
    readonly eliminator: InspectableDeadCodeEliminator;
};

function observedEliminator(trace: DeadCodeEliminationTrace): ObservedEliminator {
    const emit = fake(function (): void {
        return undefined;
    });
    const eliminator = createDeadCodeEliminator({
        createProject,
        progressBroadcaster: { emit, hasSubscribers: fake.returns(true) },
        trace
    });
    return { emit, eliminator };
}

suite('elimination reuse', function () {
    test('reuses the analyzed bundle of an identical input', async function () {
        const { eliminator } = observedEliminator(undefined);
        const input = assetInput('package', 'original');
        const first = await eliminator.eliminateBundle(input);
        assert.strictEqual(await eliminator.eliminateBundle(structuredClone(input)), first);
    });

    test('returns the requested input together with a reused bundle', async function () {
        const { eliminator } = observedEliminator(undefined);
        const input = assetInput('package', 'original');
        await eliminator.eliminateBundle(input);
        const nextInput = { ...structuredClone(input), packageLabel: 'publish' };
        const [ reused ] = await eliminator.eliminateWithInputs([ nextInput ]);
        assert.strictEqual(reused?.input, nextInput);
    });

    test('repeats the progress events of a reused bundle', async function () {
        const { emit, eliminator } = observedEliminator(undefined);
        const input = assetInput('package', 'original');
        await eliminator.eliminateBundle(input);
        await eliminator.eliminateBundle(input);
        assert.deepStrictEqual(emit.args[1], emit.args[0]);
    });

    test('analyzes an input again after its content was edited in place', async function () {
        const { eliminator } = observedEliminator(undefined);
        const fileDescription = {
            ...bundleResource('/source/notes.txt', { content: 'original' }).fileDescription
        };
        const input = inputForBundle(linkedBundle({
            contents: [ { ...bundleResource('/source/notes.txt'), fileDescription, isSubstituted: false } ]
        }));
        const first = await eliminator.eliminateBundle(input);
        fileDescription.content = 'edited';
        assert.notStrictEqual(await eliminator.eliminateBundle(input), first);
    });

    test('analyzes changed content again', async function () {
        const { eliminator } = observedEliminator(undefined);
        await eliminator.eliminateBundle(assetInput('package', 'original'));
        const changed = await eliminator.eliminateBundle(assetInput('package', 'changed'));
        assert.strictEqual(changed.contents[0]?.fileDescription.content, 'changed');
    });

    test('analyzes an input again when its elimination settings change', async function () {
        const { eliminator } = observedEliminator(undefined);
        const input = assetInput('package', 'original');
        const first = await eliminator.eliminateBundle(input);
        const disabled = { ...input, deadCodeElimination: { ...input.deadCodeElimination, enabled: false } };
        assert.notStrictEqual(await eliminator.eliminateBundle(disabled), first);
    });

    test('analyzes inputs with nonserializable metadata every time', async function () {
        const { eliminator } = observedEliminator(undefined);
        const input = assetInput('package', 'original');
        const describedInput = {
            ...input,
            bundle: {
                ...input.bundle,
                describe() {
                    return 'metadata';
                }
            }
        };
        const first = await eliminator.eliminateBundle(describedInput);
        assert.notStrictEqual(await eliminator.eliminateBundle(describedInput), first);
    });

    test('analyzes identical inputs again while tracing', async function () {
        const record = fake(function (): void {
            return undefined;
        });
        const { eliminator } = observedEliminator({ collector: { record }, retention: undefined });
        const input = assetInput('package', 'original');
        const first = await eliminator.eliminateBundle(input);
        assert.notStrictEqual(await eliminator.eliminateBundle(input), first);
    });

    test('reuses every bundle of a generation in its position', async function () {
        const { eliminator } = observedEliminator(undefined);
        const generations = [ [ assetInput('first', 'original'), assetInput('second', 'original') ] ] as const;
        const [ [ , analyzed ] ] = await eliminator.eliminateGenerations(generations);
        const [ [ , reused ] ] = await eliminator.eliminateGenerations(generations);
        assertDefined(analyzed);
        assert.strictEqual(reused?.bundle, analyzed.bundle);
    });

    test('analyzes the same inputs again when their generations change', async function () {
        const { eliminator } = observedEliminator(undefined);
        const first = assetInput('first', 'original');
        const second = assetInput('second', 'original');
        const separate = await eliminator.eliminateGenerations([ [ first ], [ second ] ]);
        const [ [ regrouped ] ] = await eliminator.eliminateGenerations([ [ first, second ] ]);
        assert.notStrictEqual(regrouped.bundle, separate[0][0].bundle);
    });
});
