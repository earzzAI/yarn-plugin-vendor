// Keeps the cache zips of the `vendorPrefixes` packages in `vendorFolder`, used
// when their registry can't be reached.
module.exports = {
  name: 'plugin-vendor',
  factory: require => {
    const fs = require('fs');
    const path = require('path');
    const {
      Cache,
      InstallMode,
      MessageName,
      SettingsType,
      structUtils
    } = require('@yarnpkg/core');
    const { npath } = require('@yarnpkg/fslib');
    const { npmConfigUtils, npmHttpUtils } = require('@yarnpkg/plugin-npm');

    const vendorDirOf = project =>
      npath.fromPortablePath(project.configuration.get('vendorFolder'));

    // Only Yarn cache zips are pruned, so other files in the folder survive
    const isCacheZip = file =>
      /-npm-.+-[0-9a-f]{10}-[0-9a-z]+\.zip$/.test(file);

    const vendoredPackages = (project, packages) => {
      const prefixes = project.configuration.get('vendorPrefixes');
      return [...packages.values()].filter(
        pkg =>
          pkg.reference.startsWith('npm:') &&
          prefixes.some(prefix =>
            structUtils.stringifyIdent(pkg).startsWith(prefix)
          )
      );
    };

    const cachePathOf = (cache, project, pkg) => {
      const checksum = project.storedChecksums.get(pkg.locatorHash) ?? null;
      return npath.fromPortablePath(cache.getLocatorPath(pkg, checksum));
    };

    // Through a temporary file, so another Yarn process can't read half a zip
    const copy = (from, to) => {
      const tmp = `${to}.${process.pid}.tmp`;
      fs.copyFileSync(from, tmp);
      fs.renameSync(tmp, to);
    };

    const sameContent = (a, b) =>
      fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));

    // Requests the package's metadata with the usual authentication
    const checkRegistry = async (configuration, ident) => {
      const registry = npmConfigUtils.getScopeRegistry(ident.scope, {
        configuration
      });
      await npmHttpUtils.get(npmHttpUtils.getIdentUrl(ident), {
        configuration,
        registry,
        ident,
        jsonResponse: true
      });
    };

    return {
      configuration: {
        vendorPrefixes: {
          description: 'Name prefixes of the packages kept in vendor/',
          type: SettingsType.STRING,
          isArray: true,
          default: []
        },
        vendorFolder: {
          description: 'Folder the vendored zips are kept in',
          type: SettingsType.ABSOLUTE_PATH,
          default: './vendor'
        }
      },
      hooks: {
        // Before fetching: fill the cache from the folder if a registry is unavailable
        async validateProject(project, report) {
          const cache = await Cache.find(project.configuration);
          const vendorDir = vendorDirOf(project);
          const missing = vendoredPackages(project, project.originalPackages)
            .map(pkg => {
              const target = cachePathOf(cache, project, pkg);
              const source = path.join(vendorDir, path.basename(target));
              return { pkg, source, target };
            })
            .filter(
              ({ source, target }) =>
                !fs.existsSync(target) && fs.existsSync(source)
            );
          if (missing.length === 0) return;

          // One check per registry, as each can be unavailable on its own
          const byRegistry = new Map();
          for (const entry of missing) {
            const registry = npmConfigUtils.getScopeRegistry(entry.pkg.scope, {
              configuration: project.configuration
            });
            if (!byRegistry.has(registry)) byRegistry.set(registry, []);
            byRegistry.get(registry).push(entry);
          }

          fs.mkdirSync(npath.fromPortablePath(cache.cwd), { recursive: true });
          for (const [registry, entries] of byRegistry) {
            try {
              await checkRegistry(project.configuration, entries[0].pkg);
            } catch (error) {
              const reason = error.message.split('\n')[0];
              report.reportWarning(
                MessageName.UNNAMED,
                `${registry} unavailable, installing vendored packages: ${reason}`
              );
              for (const { source, target } of entries) copy(source, target);
            }
          }
        },

        // After installing: make the folder match the installed packages
        async afterAllInstalled(project, { mode, persistProject }) {
          // Only new lockfile entries are fetched in this mode
          if (mode === InstallMode.UpdateLockfile) return;

          if (project.configuration.get('vendorPrefixes').length === 0) return;

          const cache = await Cache.find(project.configuration);
          const vendorDir = vendorDirOf(project);
          fs.mkdirSync(vendorDir, { recursive: true });

          const keep = new Set();
          for (const pkg of vendoredPackages(project, project.storedPackages)) {
            const source = cachePathOf(cache, project, pkg);
            const file = path.basename(source);
            const target = path.join(vendorDir, file);
            keep.add(file);
            // Packages for other platforms are not fetched
            if (!fs.existsSync(source)) continue;
            if (!sameContent(source, target)) copy(source, target);
          }

          // `workspaces focus` installs only part of the project
          if (persistProject === false) return;
          for (const file of fs.readdirSync(vendorDir))
            if (isCacheZip(file) && !keep.has(file))
              fs.unlinkSync(path.join(vendorDir, file));
        }
      }
    };
  }
};
