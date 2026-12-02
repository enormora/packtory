import assert from 'node:assert';
import { suite, test } from 'mocha';
import { renderEliminatedFiles } from './eliminated-files-renderer.ts';

suite('eliminated-files-renderer', function () {
    test('renderEliminatedFiles returns an empty string when the package has no eliminated files', function () {
        assert.strictEqual(renderEliminatedFiles([]), '');
    });

    test('renderEliminatedFiles renders a single eliminated source file with formatted bytes', function () {
        const hypertextMarkupLanguage = renderEliminatedFiles(
            [ { path: '/source/dead.js', sourceBytes: 42, reason: 'no-uses' } ]
        );

        assert.ok(hypertextMarkupLanguage.includes('<h3>Eliminated source files</h3>'));
        assert.ok(hypertextMarkupLanguage.includes('<code>/source/dead.js</code>'));
        assert.ok(hypertextMarkupLanguage.includes('42 B'));
    });

    test('renderEliminatedFiles renders multiple eliminated source files in order', function () {
        const hypertextMarkupLanguage = renderEliminatedFiles(
            [
                { path: '/source/a.js', sourceBytes: 10, reason: 'no-uses' },
                { path: '/source/b.js', sourceBytes: 20, reason: 'no-uses' }
            ]
        );

        const positionOfA = hypertextMarkupLanguage.indexOf('/source/a.js');
        const positionOfB = hypertextMarkupLanguage.indexOf('/source/b.js');
        assert.notStrictEqual(positionOfA, -1);
        assert.ok(positionOfB > positionOfA);
    });
});
