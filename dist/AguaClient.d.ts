import type { BluetoothProfile, RegisterWrite } from './BluetoothTransport';
import { Stove } from './Stove';
import type { Id, Info, Options, Register } from './types';
export declare class AguaClient {
    private options;
    private token?;
    private refreshToken?;
    private auth?;
    constructor(options: Options);
    private raw;
    private authenticate;
    login(): Promise<void>;
    request(path: string, body?: object): Promise<any>;
    getRegisters(info: Info): Promise<Register[]>;
    bluetoothProfile(info: Info): Promise<BluetoothProfile>;
    readBuffer({ id_device, id_product }: Info): Promise<any>;
    writeRegisters({ id_device, id_product }: Info, payload: RegisterWrite): Promise<any>;
    getDevices(): Promise<Stove[]>;
    job(id: Id): Promise<any>;
}
