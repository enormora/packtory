import type { AbstractValue } from './abstract-value.ts';

type NormalCompletion = { readonly type: 'normal'; };

type LoopControlCompletion = { readonly type: 'break' | 'continue'; };

type ReturnCompletion = { readonly type: 'return'; readonly value: AbstractValue; };

export type Completion = LoopControlCompletion | NormalCompletion | ReturnCompletion;

export const normalCompletion: Completion = { type: 'normal' };

export function completeIteration(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'continue' ? normalCompletion : completion;
}

export function completeLoop(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'break' ? normalCompletion : completion;
}
