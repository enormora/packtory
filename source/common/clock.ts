import { setTimeout as setTimer } from 'node:timers';

type TimerCancellation = {
    readonly [Symbol.dispose]: () => void;
};

export type Clock = {
    readonly getCurrentTimeInMilliseconds: () => number;
    readonly setTimeout: <Arguments extends readonly unknown[]>(
        handler: (...timerArguments: Arguments) => void,
        delayInMilliseconds: number,
        ...timerArguments: Arguments
    ) => TimerCancellation;
};

export function createClock(): Clock {
    return {
        getCurrentTimeInMilliseconds: Date.now,

        setTimeout: setTimer
    };
}
