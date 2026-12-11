import {decodeResponse, encodeCommand} from './bluetoothFrame';
import type {Info, Register} from './types';

export type BluetoothProfile = {
  info: Info;
  identity: string;
  security: string;
  registers: Register[];
};

export type RegisterWrite = {
  Protocol: string;
  BitData: number[];
  Endianess: string[];
  Items: number[];
  Masks: number[];
  Values: number[];
};

export interface BluetoothLink {
  write(bytes: Uint8Array): Promise<void>;
  read(): Promise<Uint8Array>;
  subscribe(listener: (bytes: Uint8Array) => void): Promise<void>;
  close(): Promise<void>;
}

const sessionQueues = new Map<string, Promise<void>>();

export class BluetoothTransport {
  readonly retryRead = false;

  constructor(
    private profile: BluetoothProfile,
    private connect: () => Promise<BluetoothLink>,
    private sessionId: string,
  ) {}

  async getRegisters() {
    return this.profile.registers;
  }

  private async session<T>(
    run: (
      exchange: (payload: Record<string, unknown>) => Promise<any>,
    ) => Promise<T>,
  ) {
    const identity = this.profile.identity.toUpperCase();
    const previous = sessionQueues.get(identity) ?? Promise.resolve();
    const operation = previous.then(() => this.openSession(run));
    const tail = operation.then(
      () => {},
      () => {},
    );
    sessionQueues.set(identity, tail);
    try {
      return await operation;
    } finally {
      if (sessionQueues.get(identity) === tail) sessionQueues.delete(identity);
    }
  }

  private async openSession<T>(
    run: (
      exchange: (payload: Record<string, unknown>) => Promise<any>,
    ) => Promise<T>,
  ) {
    const link = await this.connect();
    let notify: ((length: number) => void) | undefined;
    try {
      await link.subscribe(bytes => {
        if (bytes.length === 2) notify?.(bytes[0] + bytes[1] * 256);
      });

      const exchange = async (payload: Record<string, unknown>) => {
        const {header, body} = encodeCommand(this.sessionId, payload);
        const ready = new Promise<number>(resolve => {
          notify = resolve;
        });
        await link.write(header);
        for (let offset = 0; offset < body.length; offset += 20) {
          await link.write(body.subarray(offset, offset + 20));
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        let length: number;
        try {
          length = await Promise.race([
            ready,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () =>
                  reject(
                    Error('Bluetooth response timed out for ' + payload.Cmd),
                  ),
                5000,
              );
            }),
          ]);
        } finally {
          clearTimeout(timer);
          notify = undefined;
        }
        if (!length) throw Error('Empty Bluetooth response');
        let data = new Uint8Array(length);
        for (let offset = 0; offset < length; ) {
          const part = await link.read();
          if (!part.length) throw Error('Incomplete Bluetooth response');
          const count = Math.min(part.length, length - offset);
          data.set(part.subarray(0, count), offset);
          offset += count;
        }
        const response = decodeResponse(data);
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
    } finally {
      await link.close();
    }
  }

  private async buffers(
    exchange: (payload: Record<string, unknown>) => Promise<any>,
  ) {
    const reply = await exchange({Cmd: 'GetBufferId'});
    const ids = reply.Indexes ?? reply.indexes;
    if (!Array.isArray(ids) || !ids.length || !ids.every(Number.isInteger))
      throw Error('Invalid Bluetooth buffer list');
    return ids as number[];
  }

  private async readBuffers(
    exchange: (payload: Record<string, unknown>) => Promise<any>,
    ids: number[],
  ) {
    const Items: number[] = [],
      Values: number[] = [];
    for (const id of ids) {
      const reply = await exchange({Cmd: 'GetBufferReading', BufferId: id});
      if (
        !Array.isArray(reply.Items) ||
        !Array.isArray(reply.Values) ||
        reply.Items.length !== reply.Values.length
      )
        throw Error('Invalid Bluetooth buffer');
      Items.push(...reply.Items);
      Values.push(...reply.Values);
    }
    if (!Items.length) throw Error('No Bluetooth readings');
    return {Items, Values};
  }

  async readBuffer() {
    return this.session(async exchange =>
      this.readBuffers(exchange, await this.buffers(exchange)),
    );
  }

  async readSamples(count: number, intervalMs: number) {
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > 10 ||
      !Number.isInteger(intervalMs) ||
      intervalMs < 1000 ||
      intervalMs > 60000
    ) {
      throw RangeError(
        'Bluetooth sampling requires 1–10 readings and an interval of 1000–60000 ms',
      );
    }
    return this.session(async exchange => {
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

  async writeRegisters(_info: Info, payload: RegisterWrite) {
    return this.session(async exchange => {
      const [id] = await this.buffers(exchange);
      await exchange({Cmd: 'GetBufferReading', BufferId: id});
      return exchange({Cmd: 'RequestWriting', ...payload});
    });
  }
}
