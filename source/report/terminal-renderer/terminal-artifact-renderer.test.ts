import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PreviewArtifactNode } from '../preview/artifact-tree-builder.ts';
import { renderArtifactNode } from './terminal-artifact-renderer.ts';
import { createColors, type Colors } from './terminal-preview-renderer-shared.ts';

function colors(): Colors {
    return createColors(false);
}

suite('terminal-artifact-renderer', function () {
    test('renderArtifactNode renders a directory with a triangle marker indented by depth', function () {
        const node: PreviewArtifactNode = { type: 'directory', name: 'source', path: 'source/', depth: 1 };

        assert.strictEqual(renderArtifactNode(node, colors()), '    ▸ source/');
    });

    test('renderArtifactNode renders a file node with kind, byte size, status and badge labels', function () {
        const node: PreviewArtifactNode = {
            type: 'file',
            name: 'index.js',
            path: 'source/index.js',
            depth: 0,
            artifact: {
                path: 'source/index.js',
                sizeBytes: 42,
                kind: 'source',
                status: 'changed',
                sourcePath: '/workspace/source/index.js',
                badges: [ 'import-path-rewrite' ]
            }
        };

        assert.strictEqual(renderArtifactNode(node, colors()), '  • source/index.js (source, 42 B) [changed, rewrite]');
    });

    test('renderArtifactNode omits trailing whitespace when there are no badges and the status label is empty', function () {
        const node: PreviewArtifactNode = {
            type: 'file',
            name: 'file.txt',
            path: 'file.txt',
            depth: 0,
            artifact: {
                path: 'file.txt',
                sizeBytes: 0,
                kind: 'additional',
                sourcePath: '/workspace/file.txt',
                status: 'unchanged',
                badges: []
            }
        };

        assert.strictEqual(renderArtifactNode(node, colors()).endsWith(' '), false);
    });
});
