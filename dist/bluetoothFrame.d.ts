export declare function encodeCommand(sessionId: string, payload: Record<string, unknown>): {
    header: Uint8Array<ArrayBuffer>;
    body: Uint8Array<ArrayBuffer>;
};
export declare function decodeResponse(data: Uint8Array): any;
