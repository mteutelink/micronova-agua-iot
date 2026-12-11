"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encodeCommand = encodeCommand;
exports.decodeResponse = decodeResponse;
function encodeCommand(sessionId, payload) {
    const message = {
        mt: 'Q',
        s: { ss: 'Apk', sj: sessionId },
        r: { rj: 'Navel' },
        pl: payload,
    };
    const body = new TextEncoder().encode(JSON.stringify(message));
    if (body.length > 65535)
        throw Error('Bluetooth command too large');
    const header = Uint8Array.of(74, 83, 79, 78, body.length & 255, body.length >> 8, 249, 1);
    return { header, body };
}
function decodeResponse(data) {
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
    return response;
}
