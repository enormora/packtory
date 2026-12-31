import type { Expression, PropertyName, VariableDeclaration } from 'ts-morph';
import { expect, test } from 'tstyche';
import type { bindingHasOnlyUses } from './binding-uses.ts';

test('names of declarations are the only names whose uses can be proven', function () {
    type Name = Parameters<typeof bindingHasOnlyUses>[0];
    expect<Name>().type.toBeAssignableFrom<ReturnType<VariableDeclaration['getNameNode']>>();
    expect<Name>().type.not.toBeAssignableFrom<Expression>();
    expect<Name>().type.not.toBeAssignableFrom<PropertyName>();
});
