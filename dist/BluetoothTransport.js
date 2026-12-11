"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BluetoothTransport = void 0;
const bluetoothFrame_1 = require("./bluetoothFrame");
const sessionQueues = new Map();
class BluetoothTransport {
    profile;
    connect;
    sessionId;
    retryRead = false;
    constructor(profile, connect, sessionId) {
        this.profile = profile;
        this.connect = connect;
        this.sessionId = sessionId;
    }
    async getRegisters() {
        return this.profile.registers;
    }
    async session(run) {
        const identity = this.profile.identity.toUpperCase();
        const previous = sessionQueues.get(identity) ?? Promise.resolve();
        const operation = previous.then(() => this.openSession(run));
        const tail = operation.then(() => { }, () => { });
        sessionQueues.set(identity, tail);
        try {
            return await operation;
        }
        finally {
            if (sessionQueues.get(identity) === tail)
                sessionQueues.delete(identity);
        }
    }
    async openSession(run) {
        const link = await this.connect();
        let notify;
        try {
            await link.subscribe(bytes => {
                if (bytes.length === 2)
                    notify?.(bytes[0] + bytes[1] * 256);
            });
            const exchange = async (payload) => {
                const { header, body } = (0, bluetoothFrame_1.encodeCommand)(this.sessionId, payload);
                const ready = new Promise(resolve => {
                    notify = resolve;
                });
                await link.write(header);
                for (let offset = 0; offset < body.length; offset += 20) {
                    await link.write(body.subarray(offset, offset + 20));
                }
                let timer;
                let length;
                try {
                    length = await Promise.race([
                        ready,
                        new Promise((_, reject) => {
                            timer = setTimeout(() => reject(Error('Bluetooth response timed out for ' + payload.Cmd)), 5000);
                        }),
                    ]);
                }
                finally {
                    clearTimeout(timer);
                    notify = undefined;
                }
                if (!length)
                    throw Error('Empty Bluetooth response');
                let data = new Uint8Array(length);
                for (let offset = 0; offset < length;) {
                    const part = await link.read();
                    if (!part.length)
                        throw Error('Incomplete Bluetooth response');
                    const count = Math.min(part.length, length - offset);
                    data.set(part.subarray(0, count), offset);
                    offset += count;
                }
                const response = (0, bluetoothFrame_1.decodeResponse)(data);
                if (!response?.pl || response.pl.NackErrCode != null)
                    throw Error('Bluetooth command rejected: ' + payload.Cmd);
                return response.pl;
            };
            await exchange({
                Cmd: 'Identity',
                Id: this.profile.identity,
                Security: this.profile.security,
            });
            return await run(exchange);
        }
        finally {
            await link.close();
        }
    }
    async buffers(exchange) {
        const reply = await exchange({ Cmd: 'GetBufferId' });
        const ids = reply.Indexes ?? reply.indexes;
        if (!Array.isArray(ids) || !ids.length || !ids.every(Number.isInteger))
            throw Error('Invalid Bluetooth buffer list');
        return ids;
    }
    async readBuffers(exchange, ids) {
        const Items = [], Values = [];
        for (const id of ids) {
            const reply = await exchange({ Cmd: 'GetBufferReading', BufferId: id });
            if (!Array.isArray(reply.Items) ||
                !Array.isArray(reply.Values) ||
                reply.Items.length !== reply.Values.length)
                throw Error('Invalid Bluetooth buffer');
            Items.push(...reply.Items);
            Values.push(...reply.Values);
        }
        if (!Items.length)
            throw Error('No Bluetooth readings');
        return { Items, Values };
    }
    async readBuffer() {
        return this.session(async (exchange) => this.readBuffers(exchange, await this.buffers(exchange)));
    }
    async readSamples(count, intervalMs) {
        if (!Number.isInteger(count) ||
            count < 1 ||
            count > 10 ||
            !Number.isInteger(intervalMs) ||
            intervalMs < 1000 ||
            intervalMs > 60000) {
            throw RangeError('Bluetooth sampling requires 1–10 readings and an interval of 1000–60000 ms');
        }
        return this.session(async (exchange) => {
            const ids = await this.buffers(exchange);
            const samples = [];
            for (let index = 0; index < count; index++) {
                if (index)
                    await new Promise(resolve => setTimeout(resolve, intervalMs));
                samples.push(await this.readBuffers(exchange, ids));
            }
            return samples;
        });
    }
    async writeRegisters(_info, payload) {
        return this.session(async (exchange) => {
            const [id] = await this.buffers(exchange);
            await exchange({ Cmd: 'GetBufferReading', BufferId: id });
            return exchange({ Cmd: 'RequestWriting', ...payload });
        });
    }
}
exports.BluetoothTransport = BluetoothTransport;
