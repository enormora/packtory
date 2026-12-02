import { expect, test } from 'tstyche';
import type { DeclarationPromotions } from './declaration-companion-paths.ts';

test('a declaration promotion requires a non-empty list of ordered declaration paths', function () {
    expect<DeclarationPromotions>().type.toBeAssignableFrom<readonly [readonly ['module.d.mts', 'module.d.ts']]>();
    expect<DeclarationPromotions>().type.not.toBeAssignableFrom<readonly []>();
    expect<DeclarationPromotions>().type.not.toBeAssignableFrom<readonly [readonly []]>();
    expect<DeclarationPromotions>().type.not.toBeAssignableFrom<readonly [readonly ['module.js']]>();
});
