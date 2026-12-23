# yarn-plugin-vendor

A Yarn plugin that keeps a copy of selected packages in your repository, as a
fallback for when their registry can't be reached or won't authenticate.

Tested with Yarn 4.19.0 and `nodeLinker: node-modules`.

## Install

```sh
yarn plugin import https://raw.githubusercontent.com/earzzAI/yarn-plugin-vendor/v<version>/plugin-vendor.cjs
```

Then list the packages to vendor in `.yarnrc.yml`:

```yaml
vendorPrefixes:
  - '@my-scope/'
```

Run `yarn install` with access to the registry, and commit `vendor/`.

## Settings

| Setting          | Default    | Meaning                                                                  |
| ---------------- | ---------- | ------------------------------------------------------------------------ |
| `vendorPrefixes` | `[]`       | Name prefixes of the packages to vendor, such as `@my-scope/` or `acme-` |
| `vendorFolder`   | `./vendor` | Where the zips are kept. Use a folder inside the repository              |

## Development

```sh
yarn test
```
