// A minimal npm registry: package metadata and tarballs, behind a token
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createSync } from 'tar';

export const Token = 'secret';

const registries = [];

const tarball = manifest => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'package-'));
  fs.mkdirSync(path.join(dir, 'package'));
  fs.writeFileSync(
    path.join(dir, 'package', 'package.json'),
    JSON.stringify(manifest)
  );
  const archive = createSync({ gzip: true, cwd: dir }, ['package']);
  const data = Buffer.concat([...archive]);
  fs.rmSync(dir, { recursive: true });
  return data;
};

// `packages` maps a name to its versions, each with extra manifest fields
export const startRegistry = async packages => {
  const requests = [];
  const handle = (request, response) => {
    requests.push(request.url);
    if (request.headers.authorization !== `Bearer ${Token}`) {
      response.writeHead(401).end();
      return;
    }

    const [name, file] = decodeURIComponent(request.url.slice(1)).split('/-/');
    const manifestOf = version => ({
      name,
      version,
      ...packages[name][version]
    });
    const basename = name.split('/').pop();

    if (file) {
      const version = file.slice(basename.length + 1, -'.tgz'.length);
      response.end(tarball(manifestOf(version)));
      return;
    }

    const versions = Object.fromEntries(
      Object.keys(packages[name]).map(version => {
        const shasum = createHash('sha1')
          .update(tarball(manifestOf(version)))
          .digest('hex');
        const url = `${registry.url}/${name}/-/${basename}-${version}.tgz`;
        return [
          version,
          { ...manifestOf(version), dist: { tarball: url, shasum } }
        ];
      })
    );
    const latest = Object.keys(versions).pop();
    response.end(JSON.stringify({ name, versions, 'dist-tags': { latest } }));
  };

  let server;
  const listen = async port => {
    server = http.createServer(handle);
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  };
  await listen(0);
  const { port } = server.address();

  const registry = {
    url: `http://localhost:${port}`,
    packages,
    requests,
    async stop() {
      if (!server.listening) return;
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  };
  registries.push(registry);
  return registry;
};

export const stopRegistries = () =>
  Promise.all(registries.map(registry => registry.stop()));
