import { Stove } from './Stove';
import type { Id, Options } from './types';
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
    getDevices(): Promise<Stove[]>;
    job(id: Id): Promise<any>;
}
