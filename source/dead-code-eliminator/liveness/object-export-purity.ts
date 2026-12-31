import {
    Node as TypeScriptMorphNode,
    type Expression,
    type MethodDeclaration,
    type ObjectLiteralExpression,
    type PropertyAssignment
} from 'ts-morph';
import type { ImportedExpressionOrigin } from '../evaluation/abstract-value.ts';
import { callResultPath } from '../imported-expression-origin.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import {
    builderCallIsPure,
    builderIsSynchronous,
    builderReturnExpression,
    type BuilderFunction
} from './builder-return.ts';
import { objectDataShapeIsKnown, objectMemberName } from './object-data-shape.ts';

export type ExportPurity = 'module-namespace' | 'pure-callable' | 'pure-object' | 'unknown';

export type ExportPath = ImportedExpressionOrigin['path'];

export type ExportPurityEntry = readonly [ExportPath, ExportPurity];

type ObjectEntriesCollector = (
    exportName: ExportPath,
    initializer: ObjectLiteralExpression
) => Iterable<ExportPurityEntry>;

type SupportedObjectProperty = MethodDeclaration | PropertyAssignment;

export function callablePurity(builder: BuilderFunction): ExportPurity {
    return builderCallIsPure(builder) ? 'pure-callable' : 'unknown';
}

function propertyInitializerPurity(initializer: Expression): ExportPurity {
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        return callablePurity(initializer);
    }
    return TypeScriptMorphNode.isObjectLiteralExpression(initializer) && objectDataShapeIsKnown(initializer)
        ? 'pure-object'
        : 'unknown';
}

function supportedObjectProperty(property: TypeScriptMorphNode): SupportedObjectProperty | undefined {
    if (TypeScriptMorphNode.isMethodDeclaration(property) || TypeScriptMorphNode.isPropertyAssignment(property)) {
        return property;
    }
    return undefined;
}

function propertyPurity(property: SupportedObjectProperty): ExportPurity {
    if (TypeScriptMorphNode.isMethodDeclaration(property)) {
        return callablePurity(property);
    }
    return propertyInitializerPurity(property.getInitializerOrThrow());
}

export function* builderReturnObjectEntries(
    exportName: ExportPath,
    builder: BuilderFunction,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (!builderIsSynchronous(builder)) {
        return;
    }
    const unwrapped = unwrapExpression(builderReturnExpression(builder));
    if (TypeScriptMorphNode.isObjectLiteralExpression(unwrapped) && objectDataShapeIsKnown(unwrapped)) {
        yield* collectObjectEntries(callResultPath(exportName), unwrapped);
    }
}

function* methodReturnObjectEntries(
    propertyPath: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (TypeScriptMorphNode.isMethodDeclaration(property)) {
        yield* builderReturnObjectEntries(propertyPath, property, collectObjectEntries);
    }
}

function* propertyAssignmentReturnObjectEntries(
    propertyPath: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    if (!TypeScriptMorphNode.isPropertyAssignment(property)) {
        return;
    }
    const initializer = property.getInitializerOrThrow();
    if (TypeScriptMorphNode.isFunctionExpression(initializer) || TypeScriptMorphNode.isArrowFunction(initializer)) {
        yield* builderReturnObjectEntries(propertyPath, initializer, collectObjectEntries);
    }
}

function* objectPropertyExportEntries(
    exportName: ExportPath,
    property: TypeScriptMorphNode,
    collectObjectEntries: ObjectEntriesCollector
): Iterable<ExportPurityEntry> {
    const supportedProperty = supportedObjectProperty(property);
    if (supportedProperty === undefined) {
        return;
    }
    const name = objectMemberName(supportedProperty);
    const propertyPath: ExportPath = [ ...exportName, name ];
    yield [ propertyPath, propertyPurity(supportedProperty) ];
    yield* methodReturnObjectEntries(propertyPath, supportedProperty, collectObjectEntries);
    yield* propertyAssignmentReturnObjectEntries(propertyPath, supportedProperty, collectObjectEntries);
}

export function* objectLiteralExportEntries(
    exportName: ExportPath,
    initializer: ObjectLiteralExpression
): Iterable<ExportPurityEntry> {
    if (!objectDataShapeIsKnown(initializer)) {
        return;
    }
    for (const property of initializer.getProperties()) {
        yield* objectPropertyExportEntries(exportName, property, objectLiteralExportEntries);
    }
    yield [ exportName, 'pure-object' ];
}
