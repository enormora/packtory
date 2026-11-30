import { expect, test } from 'tstyche';
import type { ExternalDependency } from './external-dependencies.ts';

test('external dependency metadata requires a non-empty reference list', function () {
    expect<ExternalDependency>().type.not.toBeAssignableFrom<{ readonly name: string; }>();
    expect<ExternalDependency>().type.not.toBeAssignableFrom<{
        readonly name: string;
        readonly references: readonly [];
    }>();
});
