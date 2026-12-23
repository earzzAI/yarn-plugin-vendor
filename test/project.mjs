// Temporary projects that use the plugin
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const Plugin = fileURLToPath(new URL('../plugin-vendor.cjs', import.meta.url));

const projects = [];

// Yarn replaces this with the variable that `yarn()` sets
export const AuthToken = '${TEST_TOKEN:-}';

export const writeFile = (projectDir, file, content) => {
  const target = path.join(projectDir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
};

export const writeJson = (projectDir, file, value) => {
  writeFile(projectDir, file, JSON.stringify(value));
};

/**
 * Creates a project and returns its folder.
 *
 * `packageJson` and `yarnrc` are added to the default settings.
 */
export const createProject = ({ registry, packageJson, yarnrc }) => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-'));
  projects.push(projectDir);

  writeJson(projectDir, 'package.json', {
    name: 'project',
    private: true,
    packageManager: 'yarn@4.19.0',
    ...packageJson
  });

  // JSON is valid YAML
  writeJson(projectDir, '.yarnrc.yml', {
    enableTelemetry: false,
    httpRetry: 0,
    nodeLinker: 'node-modules',
    unsafeHttpWhitelist: ['localhost'],
    // Skips the minimum release age, which these versions have no date for
    npmPreapprovedPackages: ['@acme/*', '@other/*'],
    npmRegistryServer: registry.url,
    npmAlwaysAuth: true,
    npmAuthToken: AuthToken,
    vendorPrefixes: ['@acme/', '@other/'],
    plugins: ['./plugin-vendor.cjs'],
    ...yarnrc
  });

  writeFile(projectDir, 'yarn.lock', '');
  fs.copyFileSync(Plugin, path.join(projectDir, 'plugin-vendor.cjs'));

  return projectDir;
};

// Names of the files in the vendor folder, without the hashes of the zips
export const vendoredFiles = (projectDir, folder = 'vendor') => {
  const files = fs.readdirSync(path.join(projectDir, folder));
  return files
    .map(file => file.replace(/-[0-9a-f]{10}-[0-9a-z]+\.zip$/, ''))
    .sort();
};

export const removeProjects = () => {
  for (const projectDir of projects)
    fs.rmSync(projectDir, { recursive: true, force: true });
};
