"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Stove = void 0;
const formula_1 = require("./formula");
class Stove {
    info;
    client;
    registers = new Map();
    values = new Map();
    queue = Promise.resolve();
    constructor(client, info) {
        this.client = client;
        this.info = info;
    }
    async loadRegisters() {
        const registers = await this.client.getRegisters(this.info);
        this.registers = new Map(registers
            .filter((r) => typeof r.reg_key === 'string' &&
            Number.isInteger(r.mask) &&
            Number.isInteger(r.offset))
            .map((r) => [r.reg_key.toLowerCase(), r]));
        if (!this.registers.size)
            throw Error('Register map contains no valid registers');
    }
    serialize(fn) {
        const operation = this.queue.then(fn);
        this.queue = operation.then(() => { }, () => { });
        return operation;
    }
    refresh() {
        return this.serialize(async () => {
            for (let attempt = 0;; attempt++) {
                try {
                    return await this.read();
                }
                catch (error) {
                    const transient = error instanceof Error &&
                        /Stove request|HTTP (?:408|429|5\d\d)\b|fetch failed|Invalid stove readings|timeout|timed out/i.test(error.message);
                    if (this.client.retryRead === false || !transient || attempt >= 2)
                        throw error;
                    await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 5000));
                }
            }
        });
    }
    async read() {
        if (!this.registers.size)
            await this.loadRegisters();
        const result = await this.client.readBuffer(this.info);
        if (!Array.isArray(result.Items) ||
            !Array.isArray(result.Values) ||
            result.Items.length !== result.Values.length) {
            const items = Array.isArray(result.Items)
                ? result.Items.length
                : typeof result.Items;
            const values = Array.isArray(result.Values)
                ? result.Values.length
                : typeof result.Values;
            const fields = ['Cmd', 'NackErrCode', 'pl', 'items', 'values'].filter(key => Object.hasOwn(result, key));
            const code = result.NackErrCode;
            const nack = (typeof code === 'number' && Number.isFinite(code)) ||
                (typeof code === 'string' &&
                    /^(?:-?\d{1,10}|0x[\da-f]{1,8})$/i.test(code))
                ? String(code)
                : 'unavailable';
            throw Error(`Invalid stove readings (NackErrCode=${nack}, Items=${items}, Values=${values}, markers=${fields.join(',') || 'none'})`);
        }
        const raw = new Map(result.Items.map((offset, i) => [
            Number(offset),
            result.Values[i],
        ]));
        const next = new Map();
        for (const [key, r] of this.registers) {
            const word = raw.get(r.offset);
            if (typeof word !== 'number' ||
                !Number.isInteger(word) ||
                word === 0x8000)
                continue;
            let n = word & r.mask;
            const bits = r.is_word ? 16 : 8;
            if (r.with_sign && n & (1 << (bits - 1)))
                n -= 2 ** bits;
            try {
                next.set(key, (0, formula_1.evaluateFormula)(r.formula, n));
            }
            catch {
                /* Unsupported conversions remain unknown. */
            }
        }
        this.values = next;
        return Object.fromEntries(next);
    }
    supports(key) {
        return this.registers.has(key);
    }
    getRegister(key) {
        const r = this.registers.get(key);
        return r && structuredClone(r);
    }
    getValue(key) {
        return this.values.get(key) ?? null;
    }
    getOptions(key, language = 'ENG') {
        const options = this.registers.get(key)?.enc_val ?? [];
        const lang = options.some(option => option.lang === language)
            ? language
            : 'ENG';
        return options
            .filter(option => option.lang === lang)
            .map(option => ({ ...option }));
    }
    getDescription(key, language = 'ENG') {
        const value = this.getValue(key);
        return value === null
            ? null
            : (this.getOptions(key, language).find(option => option.value === value)
                ?.description ?? String(value));
    }
    enabled(key) {
        const reg = this.registers.get(key);
        if (!reg)
            return true;
        const value = this.getValue(key);
        if (value === null || reg.reg_type !== 'ENABLE')
            return null;
        return reg.enable_val
            ? reg.enable_val.some(option => option.value === value)
            : value === 1;
    }
    getEnabled(key) {
        return this.supports(key)
            ? this.enabled(key.replace(/_[^_]+$/, '_enable'))
            : false;
    }
    canWrite(key) {
        const r = this.registers.get(key);
        return (!!r &&
            !r.readonly &&
            !r.is_hex &&
            !r.is_word &&
            !r.big_endian &&
            (r.reg_type === 'SET' || key === 'status_managed_get'));
    }
    getCapabilities() {
        return Object.fromEntries(Array.from(this.registers, ([key, r]) => [
            key,
            {
                supported: true,
                enabled: this.getEnabled(key),
                writable: this.canWrite(key),
                min: r.set_min,
                max: r.set_max,
                step: r.step,
                options: this.getOptions(key),
            },
        ]));
    }
    getOnState() {
        const value = this.getValue('status_get');
        const label = this.getDescription('status_get')?.trim().toUpperCase();
        if (value === null)
            return null;
        if (value === 0 ||
            /^(OFF|FINAL CLEANING|CLEANING FINAL|STOP|SHUT OFF)$/.test(label ?? '') ||
            /ALAR[M]|ALLARM/.test(label ?? ''))
            return false;
        return label && label !== String(value) ? true : null;
    }
    setRegister(key, value) {
        return this.serialize(async () => {
            await this.read();
            await this.write(key, value);
        });
    }
    setTargetTemperature(value) {
        return this.setRegister('temp_air_set', value);
    }
    setPower(value) {
        return this.setRegister('power_set', value);
    }
    setFan(value) {
        return this.setRegister('vent_front_set', value);
    }
    setOn(on) {
        return this.serialize(async () => {
            await this.read();
            const command = on ? 'ON' : 'OFF';
            const option = this.getOptions('status_managed_get').find(item => item.description.trim().toUpperCase() === command);
            if (!option)
                throw Error('On/off command absent from register map');
            await this.write('status_managed_get', option.value);
        });
    }
    async write(key, value) {
        const reg = this.registers.get(key);
        if (!reg || !this.canWrite(key))
            throw Error('Register is not writable: ' + key);
        if (this.getEnabled(key) !== true)
            throw Error('Register is disabled: ' + key);
        if (![value, reg.set_min, reg.set_max].every(Number.isFinite) ||
            value < reg.set_min ||
            value > reg.set_max)
            throw Error('Value outside register limits');
        if (reg.step) {
            const step = (value - reg.set_min) / reg.step;
            if (Math.abs(step - Math.round(step)) > 1e-6)
                throw Error('Value does not match the register step');
        }
        if (key === 'status_managed_get') {
            const option = this.getOptions(key).find(item => item.value === value);
            const command = option?.description.trim().toLowerCase();
            if (!command ||
                !['on', 'off'].includes(command) ||
                this.enabled('status_managed_' + command + '_enable') !== true)
                throw Error('On/off command disabled');
        }
        const raw = (0, formula_1.evaluateFormula)(reg.formula_inverse, value);
        if (!Number.isInteger(raw) ||
            raw < 0 ||
            raw > 255 ||
            (raw & reg.mask) !== raw)
            throw Error('Unsupported register encoding');
        if (key !== 'status_managed_get' && this.getValue(key) === value)
            return;
        const answer = await this.client.writeRegisters(this.info, {
            Protocol: 'RWMSmaster',
            BitData: [8],
            Endianess: ['L'],
            Items: [reg.offset],
            Masks: [reg.mask],
            Values: [raw],
        });
        if (!Object.hasOwn(answer, 'Cmd'))
            throw Error('Stove did not acknowledge the write');
    }
}
exports.Stove = Stove;
