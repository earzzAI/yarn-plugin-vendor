// Runs real Yarn in a test project
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Token } from './registry.mjs';

const execFileAsync = promisify(execFile);

// Read before HOME is changed for Yarn
const CorepackHome =
  process.env.COREPACK_HOME ??
  path.join(os.homedir(), '.cache', 'node', 'corepack');

// Requests to the local registries must not go through a proxy
const ProxyVariables = Object.freeze([
  'HTTP_PROXY',
  'http_proxy',
  'YARN_HTTP_PROXY'
]);

const environment = (projectDir, token) => {
  const env = {
    ...process.env,
    HOME: path.join(projectDir, '.home'),
    COREPACK_HOME: CorepackHome,
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    CI: '',
    GITHUB_ACTIONS: '',
    YARN_ENABLE_HARDENED_MODE: 'false',
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
    // A new, empty global cache for every command
    YARN_GLOBAL_FOLDER: fs.mkdtempSync(path.join(projectDir, '.cache-')),
    TEST_TOKEN: token
  };
  for (const variable of ProxyVariables) delete env[variable];
  return env;
};

// Returns the output, and fails the test if Yarn fails
export const yarn = async (projectDir, args, { token = Token } = {}) => {
  const options = { cwd: projectDir, env: environment(projectDir, token) };
  try {
    const result = await execFileAsync('corepack', ['yarn', ...args], options);
    return result.stdout;
  } catch (error) {
    assert.fail(`${error.stdout}${error.stderr}`);
  }
};
