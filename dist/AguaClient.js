"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AguaClient = void 0;
const Stove_1 = require("./Stove");
class HttpError extends Error {
    status;
    constructor(status) {
        super(`Agua IoT HTTP ${status}`);
        this.status = status;
    }
}
class AguaClient {
    options;
    token;
    refreshToken;
    auth;
    constructor(options) {
        if (!options.email || !options.password || !options.appId)
            throw Error('Email, password and appId are required');
        this.options = options;
    }
    async raw(path, body, authorization, local = false) {
        const response = await (this.options.fetch ?? fetch)(new URL(path, 'https://nordicfire.agua-iot.com'), {
            method: body ? 'POST' : 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(15000),
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Origin: 'file://',
                id_brand: '1',
                customer_code: '132678',
                ...(authorization
                    ? { Authorization: authorization, local: String(local) }
                    : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        if (!response.ok)
            throw new HttpError(response.status);
        if (path === '/appSignup')
            return;
        return response.json();
    }
    async authenticate(expired) {
        if (this.auth)
            return this.auth;
        if (this.token && this.token !== expired)
            return;
        const work = async () => {
            let result;
            if (this.refreshToken) {
                try {
                    result = await this.raw('/refreshToken', {
                        refresh_token: this.refreshToken,
                    });
                }
                catch (error) {
                    if (!(error instanceof HttpError) ||
                        ![400, 401, 403].includes(error.status))
                        throw error;
                }
            }
            if (!result?.token) {
                const { appId, email, password } = this.options;
                await this.raw('/appSignup', {
                    phone_type: 'Android',
                    phone_id: appId,
                    phone_version: '1.0',
                    language: 'en',
                    id_app: appId,
                    push_notification_token: appId,
                    push_notification_active: false,
                });
                result = await this.raw('/userLogin', { email, password }, appId, true);
                this.refreshToken = undefined;
            }
            if (typeof result?.token !== 'string' || !result.token)
                throw Error('Cloud returned no access token');
            this.token = result.token;
            this.refreshToken = result.refresh_token ?? this.refreshToken;
        };
        this.auth = work().finally(() => {
            this.auth = undefined;
        });
        return this.auth;
    }
    async login() {
        await this.authenticate();
    }
    async request(path, body) {
        if (!/^\/(deviceList|deviceGetInfo|deviceGetRegistersMap|deviceGetBufferReading|deviceRequestWriting|deviceJobStatus\/[\w%.-]+)$/.test(path))
            throw Error('Invalid device endpoint');
        await this.authenticate();
        const token = this.token;
        try {
            return await this.raw(path, body, token);
        }
        catch (error) {
            if (!(error instanceof HttpError) || error.status !== 401)
                throw error;
            await this.authenticate(token);
            return this.raw(path, body, this.token);
        }
    }
    async getRegisters(info) {
        const { id_device, id_product } = info;
        const result = await this.request('/deviceGetRegistersMap', {
            id_device,
            id_product,
            last_update: '2018-06-03T08:59:54.043',
        });
        const map = result?.device_registers_map?.registers_map?.find((item) => String(item.id) === String(info.id_registers_map));
        if (!Array.isArray(map?.registers) || !map.registers.length)
            throw Error('Matching register map not found');
        return map.registers;
    }
    async bluetoothProfile(info) {
        const { id_device, id_product, name } = info;
        const result = await this.request('/deviceGetInfo', {
            id_device,
            id_product,
        });
        const details = result?.device_info?.[0];
        const identity = String(details?.mac ?? '')
            .replace(/[:-]/g, '')
            .toUpperCase();
        const security = String(details?.security_code ?? '');
        if (!/^[0-9A-F]{12}$/.test(identity) ||
            !security ||
            details.id_registers_map == null)
            throw Error('Bluetooth identity or credentials unavailable');
        const device = {
            id_device,
            id_product,
            name,
            id_registers_map: details.id_registers_map,
        };
        return {
            info: device,
            identity,
            security,
            registers: await this.getRegisters(device),
        };
    }
    async readBuffer({ id_device, id_product }) {
        const response = await this.request('/deviceGetBufferReading', {
            id_device,
            id_product,
            BufferId: 1,
        });
        return this.job(response?.idRequest);
    }
    async writeRegisters({ id_device, id_product }, payload) {
        const response = await this.request('/deviceRequestWriting', {
            id_device,
            id_product,
            ...payload,
        });
        return this.job(response?.idRequest);
    }
    async getDevices() {
        const result = await this.request('/deviceList', {});
        if (!Array.isArray(result?.device))
            throw Error('Invalid device list');
        return Promise.all(result.device.map(async (device) => {
            const { id_device, id_product } = device;
            const info = await this.request('/deviceGetInfo', {
                id_device,
                id_product,
            });
            const id_registers_map = info?.device_info?.[0]?.id_registers_map;
            if (id_registers_map == null)
                throw Error('Device did not identify its register map');
            return new Stove_1.Stove(this, { ...device, id_registers_map });
        }));
    }
    async job(id) {
        if (id == null || !String(id) || ['.', '..'].includes(String(id)))
            throw Error('Missing or invalid request identifier');
        const deadline = Date.now() + 30000;
        let delay = 1000;
        while (Date.now() + delay < deadline) {
            await new Promise(resolve => setTimeout(resolve, delay));
            const result = await this.request('/deviceJobStatus/' + encodeURIComponent(String(id)));
            const status = result?.jobAnswerStatus;
            if (status === 'completed') {
                if (result.jobAnswerData && typeof result.jobAnswerData === 'object')
                    return result.jobAnswerData;
                throw Error('Stove request completed without response data');
            }
            if (status !== 'waiting') {
                const detail = typeof status === 'string' && /^[a-z0-9 _-]{1,48}$/i.test(status)
                    ? status
                    : 'missing or invalid';
                throw Error('Stove request failed (job status: ' + detail + ')');
            }
            delay += 1000;
        }
        throw Error('Stove request timed out');
    }
}
exports.AguaClient = AguaClient;
