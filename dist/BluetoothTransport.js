"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BluetoothTransport = void 0;
class BluetoothTransport {
    profile;
    connect;
    sessionId;
    constructor(profile, connect, sessionId) {
        this.profile = profile;
        this.connect = connect;
        this.sessionId = sessionId;
    }
    async getRegisters() { return this.profile.registers; }
    async session(run) {
        const link = await this.connect();
        let notify;
        try {
            await link.subscribe(bytes => {
                if (bytes.length >= 2)
                    notify?.(bytes[0] + bytes[1] * 256);
            });
            const exchange = async (payload) => {
                const message = { mt: 'Q', s: { ss: 'Apk', sj: this.sessionId }, r: { rj: 'Navel' }, pl: payload };
                const body = new TextEncoder().encode(JSON.stringify(message));
                const ready = new Promise(resolve => { notify = resolve; });
                if (body.length > 65535)
                    throw Error('Bluetooth command too large');
                await link.write(Uint8Array.of(74, 83, 79, 78, body.length & 255, body.length >> 8, 249, 1));
                for (let offset = 0; offset < body.length; offset += 20) {
                    await link.write(body.subarray(offset, offset + 20));
                }
                let timer;
                let length;
                try {
                    length = await Promise.race([ready, new Promise((_, reject) => {
                            timer = setTimeout(() => reject(Error('Bluetooth response timed out for ' + payload.Cmd)), 5000);
                        })]);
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
                if (data[0] === 74 && data[1] === 83 && data[2] === 79 && data[3] === 78) {
                    const size = data[4] + 256 * data[5];
                    if (data.length < 8 + size)
                        throw Error('Incomplete Bluetooth frame');
                    data = data.subarray(8, 8 + size);
                }
                let response;
                try {
                    response = JSON.parse(new TextDecoder().decode(data));
                }
                catch {
                    throw Error('Invalid Bluetooth response');
                }
                if (!response?.pl || response.pl.NackErrCode != null)
                    throw Error('Bluetooth command rejected: ' + payload.Cmd);
                return response.pl;
            };
            await exchange({ Cmd: 'Identity', Id: this.profile.identity, Security: this.profile.security });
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
    async readBuffer() {
        return this.session(async (exchange) => {
            const Items = [], Values = [];
            for (const id of await this.buffers(exchange)) {
                const reply = await exchange({ Cmd: 'GetBufferReading', BufferId: id });
                if (!Array.isArray(reply.Items) || !Array.isArray(reply.Values) || reply.Items.length !== reply.Values.length)
                    throw Error('Invalid Bluetooth buffer');
                Items.push(...reply.Items);
                Values.push(...reply.Values);
            }
            if (!Items.length)
                throw Error('No Bluetooth readings');
            return { Items, Values };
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
