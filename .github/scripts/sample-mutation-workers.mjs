import assert from 'node:assert';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { clearInterval as stopInterval, setInterval as startInterval } from 'node:timers';
import { promisify } from 'node:util';

const commandArgumentStart = 2;
const secondsPerMinute = 60;
const millisecondsPerSecond = 1000;
const sampleIntervalMilliseconds = 1000;
const listProcesses = promisify(execFile);

function cpuTimeInSeconds(time) {
    return time.split(':').map(Number).reduce(function (seconds, value) {
        return seconds * secondsPerMinute + value;
    });
}

function parseProcessListing(listing) {
    const children = new Map();
    for (const line of listing.trim().split('\n')) {
        const [ pid, parent, cpuTime, memory, ...command ] = line.trim().split(/\s+/u);
        const child = { pid, cpuTime, memory: Number(memory), command };
        const processes = children.get(parent) ?? [];
        processes.push(child);
        children.set(parent, processes);
    }
    return children;
}

function descendantProcesses(children, pid) {
    const direct = children.get(pid) ?? [];
    return direct.flatMap(function (child) {
        return [ child, ...descendantProcesses(children, child.pid) ];
    });
}

function mutationWorkerRole(child) {
    const isWorker = child.command.some(function (argument) {
        return argument.endsWith('/child-process-proxy-worker.js');
    });
    if (!isWorker) {
        return undefined;
    }
    return child.command.includes('--experimental-strip-types') ? 'testRunner' : 'checker';
}

function tallyWorker(worker, resources) {
    const { totals, previousCpu, currentMemory } = resources;
    const role = mutationWorkerRole(worker);
    if (role === undefined) {
        return;
    }
    const cpu = cpuTimeInSeconds(worker.cpuTime);
    const previousCpuSeconds = previousCpu.get(worker.pid) ?? 0;
    totals[role].cpuSeconds += cpu < previousCpuSeconds ? cpu : cpu - previousCpuSeconds;
    previousCpu.set(worker.pid, cpu);
    currentMemory[role] += worker.memory;
}

async function sampleWorkers(rootPid, totals, previousCpu) {
    const { stdout } = await listProcesses('/bin/ps', [ '-axo', 'pid=,ppid=,time=,rss=,command=' ], {
        timeout: sampleIntervalMilliseconds
    });
    const children = parseProcessListing(stdout);
    const currentMemory = { checker: 0, testRunner: 0 };
    const workers = descendantProcesses(children, String(rootPid));
    for (const worker of workers) {
        tallyWorker(worker, { totals, previousCpu, currentMemory });
    }
    for (const [ role, total ] of Object.entries(totals)) {
        total.peakMemoryKiB = Math.max(total.peakMemoryKiB, currentMemory[role]);
    }
}

async function waitForMutationCommand(child, totals) {
    const previousCpu = new Map();
    const timer = startInterval(async function () {
        try {
            await sampleWorkers(child.pid, totals, previousCpu);
        } catch {
            stopInterval(timer);
            process.stderr.write('Mutation worker sampling ended early.\n');
        }
    }, sampleIntervalMilliseconds);
    try {
        return await once(child, 'exit');
    } finally {
        stopInterval(timer);
    }
}

const [ command, ...commandArguments ] = process.argv.slice(commandArgumentStart);
assert.ok(command);
const child = spawn(command, commandArguments, { stdio: 'inherit' });
const totals = {
    checker: { cpuSeconds: 0, peakMemoryKiB: 0 },
    testRunner: { cpuSeconds: 0, peakMemoryKiB: 0 }
};
const started = performance.now();
const [ exitCode ] = await waitForMutationCommand(child, totals);
process.exitCode = typeof exitCode === 'number' ? exitCode : 1;
process.stdout.write(`${
    JSON.stringify({
        elapsedSeconds: (performance.now() - started) / millisecondsPerSecond,
        observedWorkerResources: totals
    })
}\n`);
