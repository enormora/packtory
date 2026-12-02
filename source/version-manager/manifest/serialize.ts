import type { JsonObject } from 'type-fest';
import { serializeStableJavaScriptObjectNotation } from '../../common/stable-structured-data.ts';

function shouldPreserveArrayOrder(path: readonly string[]): boolean {
    const [ topLevelKey ] = path;
    return topLevelKey === 'imports' || topLevelKey === 'exports';
}

export function serializePackageManifest(data: Readonly<JsonObject>): string {
    return serializeStableJavaScriptObjectNotation(data, { shouldPreserveArrayOrder });
}
