import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createDeadCodeEliminationTraceCollector } from '../../test-libraries/dead-code-elimination-trace-fixtures.ts';
import { createReachabilityTrace } from './reachability-trace.ts';

suite('reachability trace', function () {
    test('does not translate internal graph edges into binding observations', function () {
        const trace = createDeadCodeEliminationTraceCollector();
        const observe = createReachabilityTrace({
            bundleName: 'example',
            trace: { collector: trace.collector, retention: undefined },
            pass: undefined
        }, {
            nodes: new Map([ [ 'virtual', function () {
                return [];
            } ] ]),
            bindingDependencies() {
                return assert.fail('Internal edges must not resolve binding traces');
            }
        }, new Set());
        observe('virtual', 'binding');
        assert.deepStrictEqual(trace.events, []);
    });

    test('does not record an edge back to a binding that was already left', function () {
        const trace = createDeadCodeEliminationTraceCollector();
        const observe = createReachabilityTrace({
            bundleName: 'example',
            trace: { collector: trace.collector, retention: undefined },
            pass: undefined
        }, {
            nodes: new Map(),
            bindingDependencies(identifier) {
                return [ identifier ];
            }
        }, new Set());
        observe('source', 'target');
        observe('target', 'source');
        assert.deepStrictEqual(trace.events, [ {
            type: 'edge-added',
            bundleName: 'example',
            fromBindingIdentifier: 'source',
            toBindingIdentifier: 'target',
            reason: 'identifier-reference'
        } ]);
    });

    test('records each newly reached binding once and preserves seeded bindings', function () {
        const trace = createDeadCodeEliminationTraceCollector();
        const observe = createReachabilityTrace({
            bundleName: 'example',
            trace: { collector: trace.collector, retention: undefined },
            pass: undefined
        }, {
            nodes: new Map(),
            bindingDependencies() {
                return [ 'seed', 'target' ];
            }
        }, new Set([ 'seed' ]));
        observe('source', 'virtual');
        observe('source', 'virtual');
        assert.deepStrictEqual(trace.events, [ {
            type: 'edge-added',
            bundleName: 'example',
            fromBindingIdentifier: 'source',
            toBindingIdentifier: 'target',
            reason: 'identifier-reference'
        } ]);
    });
});
