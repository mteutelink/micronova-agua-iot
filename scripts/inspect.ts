#!/usr/bin/env ts-node
import {AguaClient} from '../src/index';

async function main(): Promise<void> {
  const {
    AGUA_EMAIL: email,
    AGUA_PASSWORD: password,
    AGUA_APP_ID: appId,
  } = process.env;
  if (!email || !password || !appId) {
    throw new Error(
      'Set AGUA_EMAIL, AGUA_PASSWORD and AGUA_APP_ID (a persistent client UUID).',
    );
  }

  const client = new AguaClient({email, password, appId});
  const stoves = await client.getDevices();
  if (!stoves.length) {
    throw new Error('No stoves found on this Nordic Fire account.');
  }

  let failed = false;
  for (const stove of stoves) {
    try {
      await stove.refresh();
      console.log(
        JSON.stringify(
          {
            name: stove.info.name,
            capabilities: Object.fromEntries(
              Object.entries(stove.getCapabilities()).map(
                ([key, capability]) => [
                  key,
                  {...capability, value: stove.getValue(key)},
                ],
              ),
            ),
            roomTemperatureC: stove.getValue('temp_air_get'),
          },
          null,
          2,
        ),
      );
    } catch (error) {
      failed = true;
      console.error(
        `Could not read ${stove.info.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(
    `ERROR: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
