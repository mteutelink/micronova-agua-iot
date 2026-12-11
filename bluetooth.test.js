const {test} = require('node:test');
const assert = require('node:assert/strict');
const {BluetoothTransport, Stove} = require('./dist');

const profile = {
  identity: '0123456789AB',
  security: 'test-only',
  info: {id_device: 1, id_product: 2, id_registers_map: 3, name: 'Test stove'},
  registers: [
    {
      reg_key: 'power_set',
      reg_type: 'SET',
      offset: 7,
      mask: 255,
      set_min: 1,
      set_max: 5,
      step: 1,
    },
  ],
};

function simulatedStove(rejectCommand) {
  const commands = [];
  let closes = 0;
  let power = 2;

  async function connect() {
    let notify, body, remaining, response;
    return {
      async subscribe(callback) {
        notify = callback;
      },
      async close() {
        closes++;
      },
      async write(bytes) {
        const part = Buffer.from(bytes);
        if (!remaining) {
          assert.equal(part.subarray(0, 4).toString(), 'JSON');
          if (commands.length) notify(Buffer.from('{"stale":true}'));
          remaining = part.readUInt16LE(4);
          body = Buffer.alloc(0);
          return;
        }
        assert.ok(bytes.length <= 20);
        body = Buffer.concat([body, part]);
        remaining -= part.length;
        if (remaining) return;
        const {pl} = JSON.parse(body);
        commands.push(pl.Cmd);
        let answer;
        if (pl.Cmd === rejectCommand) answer = {NackErrCode: 1};
        else if (pl.Cmd === 'Identity') {
          assert.equal(pl.Id, profile.identity);
          assert.equal(pl.Security, profile.security);
          answer = {Cmd: 'Identity'};
        } else if (pl.Cmd === 'GetBufferId') answer = {Indexes: [1]};
        else if (pl.Cmd === 'GetBufferReading')
          answer = {Items: [7], Values: [power]};
        else {
          assert.equal(pl.Cmd, 'RequestWriting');
          assert.deepEqual(pl.Items, [7]);
          power = pl.Values[0];
          answer = {Cmd: 'RequestWriting'};
        }
        response = Buffer.from(JSON.stringify({pl: answer}));
        notify(Buffer.from([response.length, 0]));
      },
      async read() {
        const part = response.subarray(0, 12);
        response = response.subarray(part.length);
        return part;
      },
    };
  }

  const transport = new BluetoothTransport(profile, connect, 'test-session');
  return {
    stove: new Stove(transport, profile.info),
    transport,
    commands,
    closes: () => closes,
  };
}

test('cached Bluetooth profile supports offline reads and validated writes', async () => {
  const {stove, closes} = simulatedStove();
  assert.equal((await stove.refresh()).power_set, 2);
  await stove.setPower(4);
  assert.equal((await stove.refresh()).power_set, 4);
  await assert.rejects(stove.setPower(9), /limits/);
  assert.equal(closes(), 5);
});

test('rejects denied identity before reading and never replays a denied write', async () => {
  const unauthorized = simulatedStove('Identity');
  await assert.rejects(unauthorized.stove.refresh(), /rejected/);
  assert.deepEqual(unauthorized.commands, ['Identity']);
  assert.equal(unauthorized.closes(), 1);
  const denied = simulatedStove('RequestWriting');
  await assert.rejects(denied.stove.setPower(3), /rejected/);
  assert.equal(
    denied.commands.filter(cmd => cmd === 'RequestWriting').length,
    1,
  );
  assert.equal(denied.closes(), 2);
});

test('serializes sessions for the same module across transport instances', async () => {
  let open = 0;
  let attempts = 0;

  const connect = async () => {
    attempts++;
    assert.equal(++open, 1);
    return {
      async subscribe() {
        await new Promise(resolve => setImmediate(resolve));
        throw Error('test subscription failure');
      },
      async close() {
        open--;
      },
    };
  };

  const first = new BluetoothTransport(profile, connect, 'first');
  const second = new BluetoothTransport(profile, connect, 'second');
  const results = await Promise.allSettled([
    first.readBuffer(),
    second.readBuffer(),
  ]);
  assert.equal(attempts, 2);
  assert.equal(open, 0);
  assert.ok(
    results.every(
      result => result.reason.message === 'test subscription failure',
    ),
  );
});

test('does not immediately reopen a Bluetooth session after an error', async () => {
  let attempts = 0;
  const transport = new BluetoothTransport(
    profile,
    async () => {
      attempts++;
      throw Error('Bluetooth connect timeout');
    },
    'one-attempt',
  );
  const stove = new Stove(transport, profile.info);
  await assert.rejects(stove.refresh(), /Bluetooth connect timeout/);
  assert.equal(attempts, 1);
});

test('samples twice within one authenticated Bluetooth session', async () => {
  const {transport, commands, closes} = simulatedStove();
  const results = await transport.readSamples(2, 1000);
  assert.equal(results.length, 2);
  assert.deepEqual(commands, [
    'Identity',
    'GetBufferId',
    'GetBufferReading',
    'GetBufferReading',
  ]);
  assert.equal(closes(), 1);
});
