import type {
    ObjectLiteralExpression
} from 'ts-morph';
import { isDefined } from 'remeda';
import type { PrimitiveEvaluator } from './constant-evaluation.ts';
import { shapeEntry, type ObjectPropertyRead } from './object-member-read.ts';

export type ObjectReadShape = {
    readonly creationIsPure: boolean;
    readonly propertyRead: (key: string) => ObjectPropertyRead | undefined;
};

export function objectReadShape(
    object: ObjectLiteralExpression,
    evaluate: PrimitiveEvaluator
): ObjectReadShape | undefined {
    const entries = object.getProperties().map(function (property) {
        return shapeEntry(property, evaluate);
    });
    if (!entries.every(isDefined)) {
        return undefined;
    }
    const data = entries.flatMap(function (entry) {
        return entry.type === 'field' ? [ entry ] : [];
    });
    const fields = new Map(data.map(function (entry) {
        return [ entry.key, entry.read ];
    }));
    if (fields.size !== data.length) {
        return undefined;
    }
    const nullPrototype = entries.some(function (entry) {
        return entry.type === 'null-prototype';
    });
    return {
        creationIsPure: data.every(function (entry) {
            return entry.creationIsPure;
        }),
        propertyRead(key) {
            return fields.get(key) ?? (nullPrototype
                ? {
                    getIsPure: true,
                    value: { type: 'value', value: undefined }
                }
                : undefined);
        }
    };
}

export function propertyIsDefined(value: ObjectPropertyRead['value']): boolean {
    return value.type === 'defined' || value.type === 'value' && value.value !== undefined;
}
