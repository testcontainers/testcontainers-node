# Advanced

## Container Runtime Client

Testcontainers configures an underlying container runtime to perform its tasks. This runtime works automatically with several providers like Docker, Podman, Colima, Rancher Desktop and Testcontainers Desktop. There are too many usage examples to list here, but here are some common examples.

### Fetch container runtime information

```js
import { getContainerRuntimeClient } from "testcontainers";

const containerRuntimeClient = await getContainerRuntimeClient();

console.log(containerRuntimeClient.info);
```

### Pulling an image

```js
import { ImageName } from "testcontainers";

await containerRuntimeClient.image.pull(ImageName.fromString("alpine:3.12"))
```

### Starting a container

```js
const container = await containerRuntimeClient.container.create({ ... });
await containerRuntimeClient.container.start(container);
```

### Starting a Docker Compose environment

```js
const environment = await containerRuntimeClient.compose.up({ ... })
```

### Starting a network

```js
const network = await containerRuntimeClient.network.create({ ... })
```

## Error Handling

Errors thrown by `testcontainers` extend `TestcontainersError` and attach underlying errors as `cause`:

- `ContainerLaunchError`: container startup failures (`containerId`, `logs`)
  - `StartupTimeoutError`: wait strategy or port-binding timeouts (`strategy`, `timeout`, `containerId`)
  - `ContainerExitedError`: container exited during startup (`exitCode`, `containerId`, `logs`)
- `ContainerFetchError`: image pull, build, or missing local image failures (`imageName`, `output`)
- `PortBindingError`: missing or invalid port bindings (`port`)
- `ContainerNotFoundError`: unknown Docker Compose service/container (`containerName`)
- `ContainerRuntimeError`: container runtime discovery, Compose CLI, or credential provider failures

```js
import { GenericContainer, StartupTimeoutError } from "testcontainers";

try {
  await new GenericContainer("alpine:3.20").start();
} catch (err) {
  if (err instanceof StartupTimeoutError) {
    console.error(err.strategy, err.timeout, err.containerId, err.cause);
  }
}
```
