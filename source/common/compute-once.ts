type Cache<Key, Value> = {
    readonly get: (key: Key) => Value | undefined;
    readonly set: (key: Key, value: Value) => unknown;
};

export function computeOnce<Key, Value>(
    cache: Cache<Key, Value>,
    key: Key,
    compute: () => Value
): Value {
    const known = cache.get(key);
    if (known !== undefined) {
        return known;
    }
    const value = compute();
    cache.set(key, value);
    return value;
}
