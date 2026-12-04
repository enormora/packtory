type CallResult = { readonly type: 'call-result'; };

export type ImportedExpressionOrigin = {
    readonly from: string;
    readonly path: readonly (CallResult | string)[];
};

export function callResultPath<TPath extends ImportedExpressionOrigin['path']>(
    path: TPath
): readonly [...TPath, CallResult] {
    return [ ...path, { type: 'call-result' } ];
}

export function callResultOrigin(origin: ImportedExpressionOrigin): ImportedExpressionOrigin {
    return { from: origin.from, path: callResultPath(origin.path) };
}
