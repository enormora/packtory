import { expect, test } from 'tstyche';
import type { ChangelogOutput } from './changelog-settings.ts';

test('a package changelog uses either one shared path or explicit paths', function () {
    expect<ChangelogOutput>().type.not.toBeAssignableFrom<{
        readonly kind: 'package-file';
        readonly path: 'CHANGELOG.md';
        readonly paths: { readonly package: 'package/CHANGELOG.md'; };
    }>();
});

test('GitHub release changelogs do not carry a file destination', function () {
    expect<ChangelogOutput>().type.not.toBeAssignableFrom<{
        readonly kind: 'github-release';
        readonly path: 'CHANGELOG.md';
    }>();
});
