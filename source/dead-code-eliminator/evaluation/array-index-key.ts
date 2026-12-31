const maximumArrayIndex = 4_294_967_294;

export function isArrayIndexKey(key: string): boolean {
    return /^(?:0|[1-9]\d*)$/u.test(key) && Number(key) <= maximumArrayIndex;
}
