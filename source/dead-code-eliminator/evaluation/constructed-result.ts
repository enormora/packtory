import { isPrimitiveResult, type AbstractValue, type AllocatedRecord } from './abstract-value.ts';
import { distributedResult } from './value-distribution.ts';
import { typeOfResult } from './value-outcome.ts';

function returnsObject(value: AbstractValue): boolean | undefined {
    if (isPrimitiveResult(value)) {
        return false;
    }
    const type = typeOfResult(value);
    return type === undefined ? undefined : type === 'object' || type === 'function';
}

export function constructedResult(instance: AllocatedRecord, returned: AbstractValue): AbstractValue | undefined {
    return distributedResult(returned, function (alternative) {
        const objectReturned = returnsObject(alternative);
        if (objectReturned === undefined) {
            return undefined;
        }
        return objectReturned ? alternative : { value: instance };
    });
}
