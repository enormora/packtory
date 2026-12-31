import assert from 'node:assert';
import { suite, test } from 'mocha';
import { ts } from 'ts-morph';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { eliminateCodeModules } from '../../../source/test-libraries/eliminator-test-support.ts';
import { assertExpectedModuleSource } from '../../../source/test-libraries/expected-module-source.ts';

function printed(content: string): string {
    const sourceFile = ts.createSourceFile('index.js', content, ts.ScriptTarget.Latest);
    return ts.createPrinter().printFile(sourceFile);
}
function assertEmittedModule(content: string): void {
    const address = `data:text/javascript;base64,${Buffer.from(content).toString('base64')}`;
    assertExpectedModuleSource(`
        globalThis.events = [];
        const module = await import(${JSON.stringify(address)});
        console.log(JSON.stringify({ value: module.value, events: globalThis.events }));
    `);
}

suite('eliminator same-line effects', function () {
    const statements = [
        'const before = 1;',
        'const message = "first";',
        'globalThis.events.push(message);',
        'const between = 10;',
        'const second = globalThis.events.push("second");',
        'const after = 3;',
        'export const value = 42;'
    ];
    const singleLine = statements.join(' ');
    const variants = {
        'single line': singleLine,
        multiline: statements.join('\n'),
        printed: printed(singleLine)
    };
    for (const [ format, content ] of Object.entries(variants)) {
        test(`removes unrelated declarations and preserves effects in ${format} source`, async function () {
            const modules = await eliminateCodeModules(content, {});
            const emitted = modules.get('index.js');
            assertDefined(emitted);
            for (const name of [ 'before', 'between', 'after' ]) {
                assert.strictEqual(emitted.includes(name), false);
            }
            assertEmittedModule(emitted);
            assertEmittedModule(emitted);
            assertEmittedModule(content);
        });
    }
});
