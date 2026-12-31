import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createStatementCleanliness } from './statement-cleanliness.ts';

function lastStatementIsClean(filePath: string, content: string): boolean {
    const source = createProject().createSourceFile(filePath, content);
    const statement = source.getStatements().at(-1);
    if (statement === undefined) {
        assert.fail('expected a statement');
    }
    return createStatementCleanliness()(statement);
}

suite('statement cleanliness', function () {
    for (
        const [ statement, expected ] of [
            [ 'function use() { return run(); }', true ],
            [ 'import "./other.js";', true ],
            [ 'export {};', true ],
            [ ';', true ],
            [ 'if (true) {}', false ],
            [ 'const first = 1;', true ],
            [ 'const first = run();', false ],
            [ 'const first = 1, second = run();', false ],
            [ 'let pending, first = 1;', true ],
            [ '1;', true ],
            [ 'run();', false ],
            [ 'export default 1;', true ],
            [ 'export default run();', false ],
            [ 'class Holder {}', true ],
            [ 'class Holder { read() { return run(); } }', true ],
            [ 'class Holder { tool = run(); }', true ],
            [ 'class Holder { static tool = 1; }', false ],
            [ 'class Holder { read() { return 1; } static tool = 1; }', false ],
            [ 'class Holder { static {} }', false ],
            [ 'class Base {}\nclass Holder extends Base { read() { return 1; } }', false ],
            [ '@decorate class Holder { read() { return 1; } }', false ]
        ] as const
    ) {
        test(`considers ${statement} ${expected ? 'clean' : 'unknown'}`, function () {
            assert.strictEqual(lastStatementIsClean('index.js', statement), expected);
        });
    }

    for (const statement of [ 'interface Shape { tool: string; }', 'type Tool = string;' ]) {
        test(`considers ${statement} clean`, function () {
            assert.strictEqual(lastStatementIsClean('index.ts', statement), true);
        });
    }
});
