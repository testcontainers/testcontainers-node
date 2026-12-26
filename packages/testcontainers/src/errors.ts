export class TestcontainersError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ContainerLaunchError extends TestcontainersError {
  public readonly containerId?: string;
  public readonly logs?: string;

  constructor(message: string, options?: ErrorOptions & { containerId?: string; logs?: string }) {
    super(message, options);
    this.containerId = options?.containerId;
    this.logs = options?.logs;
  }
}

export class StartupTimeoutError extends ContainerLaunchError {
  public readonly strategy: string;
  public readonly timeout: number;

  constructor(
    message: string,
    options: ErrorOptions & {
      strategy: string;
      timeout: number;
      containerId?: string;
      logs?: string;
    }
  ) {
    super(message, options);
    this.strategy = options.strategy;
    this.timeout = options.timeout;
  }
}

export class ContainerExitedError extends ContainerLaunchError {
  public readonly exitCode?: number;

  constructor(
    message: string,
    options?: ErrorOptions & {
      exitCode?: number;
      containerId?: string;
      logs?: string;
    }
  ) {
    super(message, options);
    this.exitCode = options?.exitCode;
  }
}

export class ContainerFetchError extends TestcontainersError {
  public readonly imageName?: string;
  public readonly output?: string;

  constructor(
    message: string,
    options?: ErrorOptions & {
      imageName?: string;
      output?: string;
    }
  ) {
    super(message, options);
    this.imageName = options?.imageName;
    this.output = options?.output;
  }
}

export class PortBindingError extends TestcontainersError {
  public readonly port?: number | string;

  constructor(message: string, options?: ErrorOptions & { port?: number | string }) {
    super(message, options);
    this.port = options?.port;
  }
}

export class ContainerNotFoundError extends TestcontainersError {
  public readonly containerName?: string;

  constructor(message: string, options?: ErrorOptions & { containerName?: string }) {
    super(message, options);
    this.containerName = options?.containerName;
  }
}

export class ContainerRuntimeError extends TestcontainersError {}
