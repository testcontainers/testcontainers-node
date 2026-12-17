# Compose

## Starting a Docker compose environment

Create and start a Docker Compose environment:

```js
const { DockerComposeEnvironment } = require("testcontainers");

const composeDirectory = "/path/to/compose-directory";
const composeFile = "docker-compose.yml";

const environment = await new DockerComposeEnvironment(composeDirectory, composeFile).up();
```

You can override by providing [multiple compose files](https://docs.docker.com/compose/extends/#multiple-compose-files):

```js
const environment = await new DockerComposeEnvironment(
  composeDirectory,
  [
    composeFile1, 
    composeFile2
  ]
);
```

Provide a list of service names to only start those services:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .up(["redis", "postgres"]);
```

### With wait strategy

Pass the service name from your Compose file or the container name. A service name selects its first replica by default. To wait for another replica, pass its one-based index as the third argument.

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withWaitStrategy("redis", Wait.forLogMessage("Ready to accept connections"))
  .withWaitStrategy("postgres-1", Wait.forHealthCheck())
  .up(["redis", "postgres"]);
```

### With a default wait strategy

By default, Testcontainers waits for a service health check when one is defined in the Compose service or image. If no health check is defined, or the service disables health checks, it waits for listening ports.

If you'd like to override the default wait strategy for all services, you can do so:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withDefaultWaitStrategy(Wait.forListeningPorts())
  .up();
```

### With a pull policy

Testcontainers will automatically pull an image if it doesn't exist. This is configurable:

```js
const { DockerComposeEnvironment, PullPolicy } = require("testcontainers");

const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withPullPolicy(PullPolicy.alwaysPull())
  .up();
```

To prevent Compose from pulling service images, use `PullPolicy.neverPull()`:

```js
const { DockerComposeEnvironment, PullPolicy } = require("testcontainers");

const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withPullPolicy(PullPolicy.neverPull())
  .up();
```

This passes `--pull never` to Compose and skips the explicit pull step. Startup fails if a required image is missing locally and cannot be built. Helper images such as Ryuk are unaffected.

Create a custom pull policy:

```ts
const { GenericContainer, ImagePullPolicy } = require("testcontainers");

class CustomPullPolicy implements ImagePullPolicy {
  public shouldPull(): boolean | "never" {
    return true;
  }
}

const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withPullPolicy(new CustomPullPolicy())
  .up();
```

Custom policies follow the same [pull policy rules as containers](containers.md#with-a-pull-policy).

### With rebuild

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withBuild()
  .up();
```

### With environment file

See [environment file](https://docs.docker.com/compose/environment-variables/#using-the---env-file--option).

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withEnvironmentFile(".env.custom")
  .up();
```

### With profiles

See [profiles](https://docs.docker.com/compose/profiles/).

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withProfiles("profile1", "profile2")
  .up();
```

### With no recreate

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withNoRecreate()
  .up();
```

### With environment

Bind environment variables to the docker-compose file:

```yaml
services:
  redis:
    image: redis:${TAG}
```

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withEnvironment({ "TAG": "VALUE" })
  .up();
```

### With custom project name

See [project name](https://docs.docker.com/compose/project-name/).

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withProjectName("test")
  .up();
```

### With auto cleanup disabled

By default Testcontainers registers the compose project with Ryuk so the stack is torn down automatically when the process exits. You can disable that registration for a specific compose stack:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withProjectName("test")
  .withAutoCleanup(false)
  .up();
```

This only disables automatic cleanup. Explicit calls to `.down()`, `.stop()`, or `await using` disposal still tear the stack down as usual.

### With custom client options

See [docker-compose](https://github.com/PDMLab/docker-compose/) library.

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile)
  .withClientOptions({ executable: { standalone: true, executablePath: "/path/to/docker-compose" } })
  .up();
```


## Downing a Docker compose environment

Testcontainers by default will not wait until the environment has downed. It will simply issue the down command and return immediately. This is to save time when running tests.

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile).up();
await environment.down();
```

If you need to wait for the environment to be downed, you can provide a timeout:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile).up();
await environment.down({ timeout: 10_000 }); // 10 seconds
```

Volumes created by the environment are removed when stopped. This is configurable:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile).up();
await environment.down({ removeVolumes: false });
```

## Stopping a Docker compose environment

If you have multiple docker-compose environments which share dependencies such as networks, you can stop the environment instead of downing it:

```js
const environment = await new DockerComposeEnvironment(composeDirectory, composeFile).up();
await environment.stop();
```

## Interacting with the containers

Look up a container by its Compose service name, optionally specifying the replica index. A container name (including a custom `container_name`) also works. If the name identifies both a container and a different service, the container name takes precedence. Pass an explicit replica index to select the service.

```js
const container = environment.getContainer("alpine");
const secondReplica = environment.getContainer("alpine", 2);
```
