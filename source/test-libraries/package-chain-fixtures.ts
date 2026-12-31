type PackageFiles = Readonly<Record<string, string>>;

function numbersUpTo(length: number): readonly number[] {
    return Array.from({ length }, function (_value, index) {
        return index + 1;
    });
}

export function reexportChain(hops: number, content: string): PackageFiles {
    const links = numbersUpTo(hops).map(function (hop) {
        return [ `hop-${hop}.js`, hop < hops ? `export * from "./hop-${hop + 1}.js";` : content ] as const;
    });
    return { 'index.js': 'export * from "./hop-1.js";', ...Object.fromEntries(links) };
}

export function importChain(length: number, content: string): PackageFiles {
    const links = numbersUpTo(length - 1).map(function (link) {
        return [ `link-${link}.js`, link < length - 1 ? `import "./link-${link + 1}.js";` : '' ] as const;
    });
    return { 'index.js': `import "./link-1.js";\n${content}`, ...Object.fromEntries(links) };
}

export function layeredImports(layers: number, content: string): PackageFiles {
    const modules = numbersUpTo(layers).flatMap(function (layer) {
        const next = layer < layers ? `import "./a-${layer + 1}.js";import "./b-${layer + 1}.js";` : '';
        return [ [ `a-${layer}.js`, next ], [ `b-${layer}.js`, next ] ] as const;
    });
    return { 'index.js': `import "./a-1.js";import "./b-1.js";\n${content}`, ...Object.fromEntries(modules) };
}
