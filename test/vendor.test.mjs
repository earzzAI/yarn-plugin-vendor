// Runs real Yarn, with the plugin, against local registries that need a token
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import {
  AuthToken,
  createProject,
  removeProjects,
  vendoredFiles,
  writeFile,
  writeJson
} from './project.mjs';
import { startRegistry, stopRegistries } from './registry.mjs';
import { yarn } from './yarn.mjs';

after(async () => {
  await stopRegistries();
  removeProjects();
});

// A project with one vendored package, already installed
const installedProject = async () => {
  const registry = await startRegistry({ '@acme/a': { '1.0.0': {} } });
  const projectDir = createProject({
    registry,
    packageJson: { dependencies: { '@acme/a': '^1.0.0' } }
  });
  await yarn(projectDir, ['install']);
  registry.requests.length = 0;
  return { registry, projectDir };
};

describe('validateProject', () => {
  it('downloads from the registry when it answers', async () => {
    const { registry, projectDir } = await installedProject();

    const output = await yarn(projectDir, ['install', '--immutable']);

    assert.doesNotMatch(output, /unavailable/);
    assert.ok(registry.requests.some(url => url.endsWith('.tgz')));
  });

  it('installs the vendored zips when authentication fails', async () => {
    const { registry, projectDir } = await installedProject();

    const output = await yarn(projectDir, ['install', '--immutable'], {
      token: ''
    });

    assert.match(output, /unavailable, installing vendored packages/);
    assert.ok(!registry.requests.some(url => url.endsWith('.tgz')));
  });

  it('checks each registry separately', async () => {
    const registry = await startRegistry({ '@acme/a': { '1.0.0': {} } });
    const other = await startRegistry({ '@other/b': { '1.0.0': {} } });
    const projectDir = createProject({
      registry,
      packageJson: {
        dependencies: { '@acme/a': '^1.0.0', '@other/b': '^1.0.0' }
      },
      yarnrc: {
        npmScopes: {
          other: {
            npmRegistryServer: other.url,
            npmAlwaysAuth: true,
            npmAuthToken: AuthToken
          }
        }
      }
    });
    await yarn(projectDir, ['install']);
    await other.stop();

    const output = await yarn(projectDir, ['install', '--immutable']);

    assert.match(output, /unavailable, installing vendored packages/);
  });
});

describe('afterAllInstalled', () => {
  it('replaces the zips of updated packages', async () => {
    const { registry, projectDir } = await installedProject();
    registry.packages['@acme/a']['1.1.0'] = {};

    await yarn(projectDir, ['up', '-R', '@acme/*']);

    assert.deepEqual(vendoredFiles(projectDir), ['@acme-a-npm-1.1.0']);
  });

  it('writes to vendorFolder and leaves other files there', async () => {
    const registry = await startRegistry({ '@acme/a': { '1.0.0': {} } });
    const projectDir = createProject({
      registry,
      packageJson: { dependencies: { '@acme/a': '^1.0.0' } },
      yarnrc: { vendorFolder: './third_party' }
    });
    writeFile(projectDir, 'third_party/other.zip', 'not from Yarn');

    await yarn(projectDir, ['install']);

    assert.deepEqual(vendoredFiles(projectDir, 'third_party'), [
      '@acme-a-npm-1.0.0',
      'other.zip'
    ]);
  });

  it('skips optional packages for other platforms', async () => {
    const registry = await startRegistry({
      '@acme/a': { '1.0.0': {} },
      '@acme/other-os': {
        '1.0.0': { os: [process.platform === 'win32' ? 'linux' : 'win32'] }
      }
    });
    const projectDir = createProject({
      registry,
      packageJson: {
        dependencies: { '@acme/a': '^1.0.0' },
        optionalDependencies: { '@acme/other-os': '^1.0.0' }
      }
    });

    await yarn(projectDir, ['install']);

    assert.deepEqual(vendoredFiles(projectDir), ['@acme-a-npm-1.0.0']);
  });

  it('keeps every zip in a focused install', async () => {
    const registry = await startRegistry({
      '@acme/a': { '1.0.0': {} },
      '@acme/b': { '1.0.0': {} }
    });
    const projectDir = createProject({
      registry,
      packageJson: {
        workspaces: ['packages/*'],
        dependencies: { '@acme/a': '^1.0.0' }
      }
    });
    writeJson(projectDir, 'packages/w/package.json', {
      name: 'w',
      dependencies: { '@acme/b': '^1.0.0' }
    });
    await yarn(projectDir, ['install']);

    await yarn(projectDir, ['workspaces', 'focus', 'project']);

    assert.deepEqual(vendoredFiles(projectDir), [
      '@acme-a-npm-1.0.0',
      '@acme-b-npm-1.0.0'
    ]);
  });
});
