import type { AguaClient } from './AguaClient';
import type { Info, Register } from './types';
type StoveTransport = Pick<AguaClient, 'getRegisters' | 'readBuffer' | 'writeRegisters'> & {
    retryRead?: boolean;
};
export declare class Stove {
    readonly info: Info;
    private client;
    private registers;
    private values;
    private queue;
    constructor(client: StoveTransport, info: Info);
    private loadRegisters;
    private serialize;
    refresh(): Promise<{
        [k: string]: number;
    }>;
    private read;
    supports(key: string): boolean;
    getRegister(key: string): Register | undefined;
    getValue(key: string): number | null;
    getOptions(key: string, language?: string): {
        value: number;
        lang: string;
        description: string;
    }[];
    getDescription(key: string, language?: string): string | null;
    private enabled;
    getEnabled(key: string): boolean | null;
    canWrite(key: string): boolean;
    getCapabilities(): {
        [k: string]: {
            supported: boolean;
            enabled: boolean | null;
            writable: boolean;
            min: number;
            max: number;
            step: number | undefined;
            options: {
                value: number;
                lang: string;
                description: string;
            }[];
        };
    };
    getOnState(): boolean | null;
    setRegister(key: string, value: number): Promise<void>;
    setTargetTemperature(value: number): Promise<void>;
    setPower(value: number): Promise<void>;
    setFan(value: number): Promise<void>;
    setOn(on: boolean): Promise<void>;
    private write;
}
export {};
