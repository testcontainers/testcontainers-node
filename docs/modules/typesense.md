# Typesense

## Install

```bash
npm install @testcontainers/typesense --save-dev
```

## Examples

These examples use the following libraries:

- [typesense](https://www.npmjs.com/package/typesense)

        npm install typesense

Choose an image from the [container registry](https://hub.docker.com/r/typesense/typesense) and substitute `IMAGE`.

### Index and search

<!--codeinclude-->
[](../../packages/modules/typesense/src/typesense-container.test.ts) inside_block:typesenseIndexAndSearch
<!--/codeinclude-->

### With API key

<!--codeinclude-->
[](../../packages/modules/typesense/src/typesense-container.test.ts) inside_block:typesenseWithApiKey
<!--/codeinclude-->
