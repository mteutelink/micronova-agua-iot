export type Id = string | number;
export type Budget = {
    day: string;
    count: number;
};
export type Options = {
    email: string;
    password: string;
    appId: string;
    fetch?: typeof fetch;
    writeBudgetStore?: {
        get(id: string): Promise<Budget | undefined>;
        set(id: string, budget: Budget): Promise<void>;
    };
};
export type Info = {
    id_device: Id;
    id_product: Id;
    name: string;
    id_registers_map: Id;
};
export type Register = {
    reg_key: string;
    reg_type: string;
    offset: number;
    mask: number;
    formula?: string;
    formula_inverse?: string;
    readonly?: boolean;
    set_min: number;
    set_max: number;
    step?: number;
    eeprom?: boolean;
    is_hex?: boolean;
    is_word?: boolean;
    big_endian?: boolean;
    with_sign?: boolean;
    enc_val?: {
        value: number;
        lang: string;
        description: string;
    }[];
    enable_val?: {
        value: number;
    }[];
};
