const registerBinding = Symbol('register external binding');

export type ExternalSeeds = {
    readonly [registerBinding]: (seed: string) => boolean;
    readonly has: (seed: string) => boolean;
    readonly [Symbol.iterator]: () => IterableIterator<string>;
};

function externalSeedsStartingWith(first: string): ExternalSeeds {
    const seeds = new Set([ first ]);
    return {
        [registerBinding](seed) {
            if (seeds.has(seed)) {
                return false;
            }
            seeds.add(seed);
            return true;
        },
        has(seed) {
            return seeds.has(seed);
        },
        [Symbol.iterator]() {
            return seeds.values();
        }
    };
}

export type SeedMap = ReadonlyMap<string, ExternalSeeds>;

export type CrossBundleSeedStore = {
    readonly seeds: SeedMap;
    readonly register: (bundleName: string, seed: string) => boolean;
};

export function createSeedStore(): CrossBundleSeedStore {
    const seeds = new Map<string, ExternalSeeds>();
    return {
        seeds,
        register(bundleName, seed) {
            const registered = seeds.get(bundleName);
            if (registered === undefined) {
                seeds.set(bundleName, externalSeedsStartingWith(seed));
                return true;
            }
            return registered[registerBinding](seed);
        }
    };
}
