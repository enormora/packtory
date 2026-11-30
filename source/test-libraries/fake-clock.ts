import type { Clock } from '../common/clock.ts';

type FakeClockOptions = {
    readonly initialTimestamp?: number;
};

type HandlerInformation = {
    readonly executionTimestamp: number;
    readonly handler: () => void;
};

export type FakeClock = Clock & {
    readonly tick: (delayInMilliseconds: number) => void;
};

export function createFakeClock(options: FakeClockOptions = {}): FakeClock {
    const { initialTimestamp = 0 } = options;

    let currentTimestamp = initialTimestamp;
    const handlers = new Set<HandlerInformation>();

    function runScheduledHandlers(): void {
        Array.from(handlers).forEach(function (handlerInformation) {
            if (currentTimestamp >= handlerInformation.executionTimestamp) {
                handlers.delete(handlerInformation);
                handlerInformation.handler();
            }
        });
    }

    return {
        getCurrentTimeInMilliseconds() {
            return currentTimestamp;
        },

        setTimeout<Arguments extends readonly unknown[]>(
            handler: (...timerArguments: Arguments) => void,
            delayInMilliseconds: number,
            ...timerArguments: Arguments
        ) {
            if (delayInMilliseconds < 0) {
                throw new Error(`Invalid delay ${delayInMilliseconds}, must be greater than or equal to 0`);
            }

            if (!Number.isFinite(delayInMilliseconds)) {
                throw new TypeError('Invalid delay, must be a finite number');
            }

            const scheduledHandler = {
                executionTimestamp: currentTimestamp + delayInMilliseconds,
                handler() {
                    handler(...timerArguments);
                }
            };
            handlers.add(scheduledHandler);
            runScheduledHandlers();

            return {
                [Symbol.dispose]() {
                    handlers.delete(scheduledHandler);
                }
            };
        },

        tick(delayInMilliseconds) {
            currentTimestamp += delayInMilliseconds;
            runScheduledHandlers();
        }
    };
}
