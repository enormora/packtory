import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { assertDeepSubset, assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { createProject } from '../../../source/test-libraries/typescript-project.ts';
import { bundleForCodeFile, inputForBundle } from '../../../source/test-libraries/eliminator-test-support.ts';
import {
    createDeadCodeEliminator,
    type InspectableDeadCodeEliminator
} from '../../../source/dead-code-eliminator/eliminator.ts';
import type { EliminationInput } from '../../../source/dead-code-eliminator/analyzed-bundle.ts';
import type { DeadCodeEliminationTrace } from '../../../source/dead-code-eliminator/trace.ts';

function eliminationInput(content: string): readonly [EliminationInput] {
    return [ inputForBundle(bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content
    })) ];
}

type EditableEliminationInput = {
    readonly inputs: readonly [EliminationInput];
    readonly replaceContent: (content: string) => void;
};

function editableEliminationInput(content: string): EditableEliminationInput {
    const [ input ] = eliminationInput(content);
    const [ resource, ...otherResources ] = input.bundle.contents;
    assertDefined(resource);
    const fileDescription = { ...resource.fileDescription };
    return {
        inputs: [ {
            ...input,
            bundle: { ...input.bundle, contents: [ { ...resource, fileDescription }, ...otherResources ] }
        } ],
        replaceContent(nextContent) {
            fileDescription.content = nextContent;
        }
    };
}

type ObservedEliminator = {
    readonly projects: SinonSpy;
    readonly emit: SinonSpy;
    readonly eliminator: InspectableDeadCodeEliminator;
};

function observedEliminator(trace: DeadCodeEliminationTrace): ObservedEliminator {
    const projects = fake(function () {
        return createProject();
    });
    const emit = fake(function (): void {
        return undefined;
    });
    const eliminator = createDeadCodeEliminator({
        createProject: projects,
        progressBroadcaster: { emit, hasSubscribers: fake.returns(true) },
        trace
    });
    return { projects, emit, eliminator };
}

suite('eliminator reuse', function () {
    test('observes edits to a previously analyzed input object', async function () {
        const { projects, eliminator } = observedEliminator(undefined);
        const { inputs, replaceContent } = editableEliminationInput('const dead = 1; export const value = 42;');
        await eliminator.eliminate(inputs);
        replaceContent('export const renamed = 43;');
        const changed = await eliminator.eliminate(inputs);
        assert.match(changed[0]?.contents[0]?.fileDescription.content ?? '', /renamed/u);
        assert.strictEqual(projects.callCount, 2);
    });

    test('continues analyzing inputs with nonserializable metadata', async function () {
        const { projects, eliminator } = observedEliminator(undefined);
        const original = eliminationInput('const dead = 1; export const value = 42;').map(function (input) {
            return {
                ...input,
                bundle: {
                    ...input.bundle,
                    describe() {
                        return 'metadata';
                    }
                }
            };
        });
        const first = await eliminator.eliminate(original);
        assert.deepStrictEqual(await eliminator.eliminate(original), first);
        assert.strictEqual(projects.callCount, 2);
    });

    test('reuses identical graphs and preserves progress events without rebuilding compiler projects', async function () {
        const { projects, emit, eliminator } = observedEliminator(undefined);
        const [ input ] = eliminationInput('const dead = 1; export const value = 42;');
        const first = await eliminator.eliminateBundle(input);
        const nextInput = { ...structuredClone(input), packageLabel: 'publish' };
        const [ reused ] = await eliminator.eliminateWithInputs([ nextInput ]);
        assert.strictEqual(reused?.input, nextInput);
        assert.strictEqual(reused.bundle, first);
        assert.strictEqual(await eliminator.eliminateBundle(structuredClone(input)), first);
        assertDeepSubset(
            { projects, emit },
            {
                projects: { callCount: 1 },
                emit: {
                    callCount: 3,
                    firstCall: { arguments: emit.secondCall.args },
                    thirdCall: {
                        arguments: [ 'eliminationCompleted', { perBundle: [ { packageName: 'package' } ] } ]
                    }
                }
            }
        );
    });

    test('preserves the requested generations when reusing analysis results', async function () {
        const { projects, eliminator } = observedEliminator(undefined);
        const [ first ] = eliminationInput('export const value = 42;');
        const [ other ] = eliminationInput('export const other = 43;');
        const second = { ...other, bundle: { ...other.bundle, name: 'other-package' } };

        await eliminator.eliminateGenerations([ [ first ], [ second ] ]);
        const generations = [ [ first, second ] ] as const;
        const regrouped = await eliminator.eliminateGenerations(generations);

        assert.deepStrictEqual(
            regrouped.map(function (generation) {
                return generation.map(function ({ input }) {
                    return input;
                });
            }),
            generations
        );
        assert.deepStrictEqual(await eliminator.eliminateGenerations(generations), regrouped);
        assert.strictEqual(projects.callCount, 4);
    });

    test('recomputes changed source contents and elimination settings', async function () {
        const { projects, eliminator } = observedEliminator(undefined);
        await eliminator.eliminate(eliminationInput('const dead = 1; export const value = 42;'));
        const changed = eliminationInput('const dead = 1; export const value = 43;');
        const output = await eliminator.eliminate(changed);
        assert.strictEqual(output[0]?.contents[0]?.fileDescription.content.includes('43'), true);
        assert.strictEqual(projects.callCount, 2);
        const disabled = changed.map(function (input) {
            return { ...input, deadCodeElimination: { ...input.deadCodeElimination, enabled: false } };
        });
        const preserved = await eliminator.eliminate(disabled);
        assert.strictEqual(preserved[0]?.contents[0]?.fileDescription.content.includes('dead'), true);
        assert.strictEqual(projects.callCount, 3);
    });

    test('repeats full traces for identical inputs', async function () {
        const record = fake(function (): void {
            return undefined;
        });
        const { projects, eliminator } = observedEliminator({ collector: { record }, retention: undefined });
        const original = eliminationInput('const dead = 1; export const value = 42;');
        await eliminator.eliminate(original);
        const first = record.args.slice();
        assert.ok(first.length > 0);
        await eliminator.eliminate(structuredClone(original));
        assert.deepStrictEqual(record.args.slice(first.length), first);
        assert.strictEqual(projects.callCount, 2);
    });
});
