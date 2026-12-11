import type { Info, Register } from './types';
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
export declare class BluetoothTransport {
    private profile;
    private connect;
    private sessionId;
    readonly retryRead = false;
    constructor(profile: BluetoothProfile, connect: () => Promise<BluetoothLink>, sessionId: string);
    getRegisters(): Promise<Register[]>;
    private session;
    private openSession;
    private buffers;
    private readBuffers;
    readBuffer(): Promise<{
        Items: number[];
        Values: number[];
    }>;
    readSamples(count: number, intervalMs: number): Promise<{
        Items: number[];
        Values: number[];
    }[]>;
    writeRegisters(_info: Info, payload: RegisterWrite): Promise<any>;
}
