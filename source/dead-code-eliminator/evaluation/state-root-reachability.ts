import { SyntaxKind, type Identifier, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { computeOnce } from '../../common/compute-once.ts';
import { isPackageSource } from './package-export.ts';
import { packageRootOf } from './package-module-graph.ts';

export type Memo<Key, Value> = (key: Key, compute: () => Value) => Value;

export function createMemo<Key, Value>(): Memo<Key, Value> {
    const values = new Map<Key, { readonly value: Value; }>();
    return function (key, compute) {
        return computeOnce(values, key, function () {
            return { value: compute() };
        })
            .value;
    };
}

export function createRecursionSafeMemo<Key>(): Memo<Key, boolean> {
    const values = new Map<Key, boolean>();
    return function (key, compute) {
        const known = values.get(key);
        if (known !== undefined) {
            return known;
        }
        values.set(key, false);
        const value = compute();
        values.set(key, value);
        return value;
    };
}

function referencedDeclarations(identifier: Identifier): readonly TypeScriptMorphNodeType[] {
    const symbol = identifier.getSymbol();
    const target = symbol?.isAlias() === true ? symbol.getAliasedSymbol() : symbol;
    return target?.getDeclarations() ?? [];
}

export function createReachability(root: string): (node: TypeScriptMorphNodeType) => boolean {
    const memo = createRecursionSafeMemo<TypeScriptMorphNodeType>();
    return function reaches(node: TypeScriptMorphNodeType): boolean {
        return memo(node, function () {
            return node.getDescendantsOfKind(SyntaxKind.Identifier).some(function (identifier) {
                return referencedDeclarations(identifier).some(function (declaration) {
                    const source = declaration.getSourceFile();
                    if (isPackageSource(source)) {
                        return packageRootOf(source) === root;
                    }
                    return !source.isDeclarationFile() && reaches(declaration);
                });
            });
        });
    };
}
