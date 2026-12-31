import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    declarationCompanionCandidates,
    isDeclarationCompanionFilePath,
    sourceDeclarationCandidates
} from './declaration-companion-paths.ts';

suite('declaration-companion-paths', function () {
    test('declarationCompanionCandidates() returns module-specific declaration candidates', function () {
        assert.deepStrictEqual(declarationCompanionCandidates('/source/index.js'), [ '/source/index.d.ts' ]);
        assert.deepStrictEqual(declarationCompanionCandidates('/source/index.mjs'), [
            '/source/index.d.mts',
            '/source/index.d.ts'
        ]);
        assert.deepStrictEqual(declarationCompanionCandidates('/source/index.cjs'), [
            '/source/index.d.cts',
            '/source/index.d.ts'
        ]);
    });

    test('declarationCompanionCandidates() returns no candidates for non-js files', function () {
        assert.deepStrictEqual(declarationCompanionCandidates('/source/data.json'), []);
    });

    test('sourceDeclarationCandidates() returns module-specific declaration candidates', function () {
        assert.deepStrictEqual(sourceDeclarationCandidates('/source/index.ts'), [ '/source/index.d.ts' ]);
        assert.deepStrictEqual(sourceDeclarationCandidates('/source/index.tsx'), [ '/source/index.d.ts' ]);
        assert.deepStrictEqual(sourceDeclarationCandidates('/source/index.mts'), [
            '/source/index.d.mts',
            '/source/index.d.ts'
        ]);
        assert.deepStrictEqual(sourceDeclarationCandidates('/source/index.cts'), [
            '/source/index.d.cts',
            '/source/index.d.ts'
        ]);
    });

    test('sourceDeclarationCandidates() returns no candidates for files that are not TypeScript sources', function () {
        for (const filePath of [ 'index.js', 'index.d.ts', 'index.d.mts', 'index.d.cts', 'index' ]) {
            assert.deepStrictEqual(sourceDeclarationCandidates(filePath), [], filePath);
        }
    });

    test('isDeclarationCompanionFilePath() recognizes declaration companion file paths', function () {
        assert.strictEqual(isDeclarationCompanionFilePath('/source/index.d.ts'), true);
        assert.strictEqual(isDeclarationCompanionFilePath('/source/index.d.mts'), true);
        assert.strictEqual(isDeclarationCompanionFilePath('/source/index.d.cts'), true);
        assert.strictEqual(isDeclarationCompanionFilePath('/source/index.js'), false);
        for (const filePath of [ 'indexXd.ts', 'index.dXts', 'index.d.ts.json', 'index.d.xts' ]) {
            assert.strictEqual(isDeclarationCompanionFilePath(filePath), false, filePath);
        }
    });

    test('rejects repeated module suffixes', function () {
        const repeatedModuleMarker = 'm'.repeat(2);
        assert.strictEqual(isDeclarationCompanionFilePath(`index.d.${repeatedModuleMarker}ts`), false);
    });
});
