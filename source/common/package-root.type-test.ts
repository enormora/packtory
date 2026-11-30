import { expect, test } from 'tstyche';
import { rootFiles } from './package-root.ts';

test('every package root has a first file', function () {
    expect(rootFiles({ javaScript: 'index.js' })[0]).type.not.toBeAssignableFrom<undefined>();
    expect(rootFiles({ declarationFile: 'index.d.ts' })[0]).type.not.toBeAssignableFrom<undefined>();
    expect(rootFiles({ json: 'config.json' })[0]).type.not.toBeAssignableFrom<undefined>();
});
