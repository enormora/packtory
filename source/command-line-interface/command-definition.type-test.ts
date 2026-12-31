import { describe, expect, test } from 'tstyche';
import { defineCommand, defineCommandGroup } from './command-definition.ts';

const build = defineCommand({
    name: 'build',
    arguments: {},
    handler() {
        return undefined;
    }
});

describe('command definition', function () {
    test('keeps the literal name of a command', function () {
        expect(build.name).type.toBe<'build'>();
    });

    test('keeps the literal name of a command group', function () {
        expect(defineCommandGroup({ name: 'tools', commands: { build } }).name).type.toBe<'tools'>();
    });

    test('accepts commands under their own name', function () {
        expect(defineCommandGroup).type.toBeCallableWith({ name: 'tools', commands: { build } });
    });

    test('rejects a command under another name', function () {
        expect(defineCommandGroup).type.not.toBeCallableWith({ name: 'tools', commands: { compile: build } });
    });
});
