import type { BindingElement } from 'ts-morph';
import { bindingHasOnlyUses } from '../binding-uses.ts';
import type { PrimitiveEvaluator } from '../evaluation/constant-evaluation.ts';
import {
    propertyIsDefined,
    type ObjectReadShape
} from '../evaluation/object-read-shape.ts';
import { returnCreationIsPure } from '../liveness/returned-structure-purity.ts';
import { staticPropertyName } from '../liveness/object-data-shape.ts';
import type { PureObjectPropertyRead } from '../evaluation/object-member-read.ts';

function defaultCanDisappear(
    element: BindingElement,
    field: PureObjectPropertyRead,
    evaluate: PrimitiveEvaluator
): boolean {
    const fallback = element.getInitializer();
    return fallback === undefined || propertyIsDefined(field.value) || evaluate(fallback) !== undefined ||
        returnCreationIsPure(fallback, new Set());
}

export function elementCanDisappear(
    element: BindingElement,
    shape: ObjectReadShape,
    evaluate: PrimitiveEvaluator
): boolean {
    const name = element.getNameNode();
    const key = staticPropertyName(element);
    if (
        key === undefined || element.getDotDotDotToken() !== undefined || !bindingHasOnlyUses(name, element, new Set())
    ) {
        return false;
    }
    const field = shape.propertyRead(key);
    return field?.getIsPure === true && defaultCanDisappear(element, field, evaluate);
}
