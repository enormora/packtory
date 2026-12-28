import { flushCompileCache } from 'node:module';
import type { Context, RootHookObject } from 'mocha';
import { restore } from 'sinon';
import { MockAgent, setGlobalDispatcher } from 'undici';

const network = new MockAgent();
network.disableNetConnect();
setGlobalDispatcher(network);

export const mochaHooks: RootHookObject = {
    beforeAll: flushCompileCache,
    afterEach(this: Context): void {
        restore();
        // eslint-disable-next-line enormora-typescript/no-this-expressions -- Mocha supplies its hook context through this.
        const completedTest = this.currentTest;
        if (completedTest !== undefined) {
            delete completedTest.callback;
        }
    }
};
