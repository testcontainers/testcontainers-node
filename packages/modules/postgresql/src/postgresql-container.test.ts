import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "pg";
import { PostgreSqlContainer } from "./postgresql-container";
import { IMAGES } from "./test-helper";

const SSL_CA_CERT = path.resolve(__dirname, "test-certs/ca.crt");
const SSL_SERVER_CERT = path.resolve(__dirname, "test-certs/server.crt");
const SSL_SERVER_KEY = path.resolve(__dirname, "test-certs/server.key");
const CREATE_TABLE_SCRIPT = path.resolve(__dirname, "test-init-scripts/z-create-table.sql");
const INSERT_ROWS_SCRIPT = path.resolve(__dirname, "test-init-scripts/a-insert-rows.sql");
const SHELL_INIT_SCRIPT = path.resolve(__dirname, "test-init-scripts/b-insert-shell.sh");

describe.each(IMAGES)("PostgreSqlContainer (%s)", { concurrent: false, timeout: 180_000 }, (image) => {
  it.concurrent("should connect and return a query result", async () => {
    // pgConnect {
    await using container = await new PostgreSqlContainer(image).start();

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
    });
    await client.connect();

    const result = await client.query("SELECT 1");
    expect(result.rows[0]).toEqual({ "?column?": 1 });

    await client.end();
    // }
  });

  it.concurrent("should work with database URI", async () => {
    // pgUriConnect {
    await using container = await new PostgreSqlContainer(image).start();

    const client = new Client({
      connectionString: container.getConnectionUri(),
    });
    // }
    await client.connect();

    const result = await client.query("SELECT 1");
    expect(result.rows[0]).toEqual({ "?column?": 1 });

    await client.end();
  });

  it.concurrent("should set database", async () => {
    // pgSetDatabase {
    await using container = await new PostgreSqlContainer(image).withDatabase("customDatabase").start();
    // }

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
    });
    await client.connect();

    const result = await client.query("SELECT current_database()");
    expect(result.rows[0]).toEqual({ current_database: "customDatabase" });

    await client.end();
  });

  it.concurrent("should set username", async () => {
    // pgSetUsername {
    await using container = await new PostgreSqlContainer(image).withUsername("customUsername").start();
    // }

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
    });
    await client.connect();

    const result = await client.query("SELECT current_user");
    expect(result.rows[0]).toEqual({ current_user: "customUsername" });

    await client.end();
  });

  it.concurrent("should start when credentials contain shell characters", async () => {
    await using container = await new PostgreSqlContainer(image)
      .withDatabase("data base")
      .withUsername("us;er")
      .withPassword("p&ss 'word")
      .withStartupTimeout(30_000)
      .start();

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
    });
    await client.connect();

    const result = await client.query("SELECT current_database(), current_user");
    expect(result.rows[0]).toEqual({ current_database: "data base", current_user: "us;er" });

    await client.end();
  });

  it.concurrent("should work with restarted container", async () => {
    await using container = await new PostgreSqlContainer(image).start();
    await container.restart();

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
    });
    await client.connect();

    const result = await client.query("SELECT 1");
    expect(result.rows[0]).toEqual({ "?column?": 1 });

    await client.end();
  });

  it.concurrent("should allow custom healthcheck", async () => {
    const container = new PostgreSqlContainer(image).withHealthCheck({
      test: ["CMD-SHELL", "exit 1"],
      interval: 100,
      retries: 0,
      timeout: 0,
    });

    await expect(() => container.start()).rejects.toThrow();
  });

  it.concurrent("should connect with SSL", async () => {
    // pgSslConnect {
    await using container = await new PostgreSqlContainer(image)
      .withSSLCert(SSL_CA_CERT, SSL_SERVER_CERT, SSL_SERVER_KEY)
      .start();

    const client = new Client({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getPassword(),
      ssl: {
        rejectUnauthorized: false,
      },
    });
    await client.connect();

    const result = await client.query("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
    expect(result.rows[0]).toEqual({ ssl: true });

    await client.end();
    // }
  });

  it.concurrent("should validate SSL certificate paths", () => {
    const container = new PostgreSqlContainer(image);

    expect(() => container.withSSL("", "server.key")).toThrow("SSL certificate file should not be empty.");
    expect(() => container.withSSL("server.crt", "")).toThrow("SSL key file should not be empty.");
    expect(() => container.withSSLCert("", "server.crt", "server.key")).toThrow(
      "SSL CA certificate file should not be empty."
    );
  });

  it.concurrent("should run init scripts in the order provided", async () => {
    // pgInitScripts {
    await using container = await new PostgreSqlContainer(image)
      .withInitScripts(CREATE_TABLE_SCRIPT, INSERT_ROWS_SCRIPT, SHELL_INIT_SCRIPT)
      .start();

    const client = new Client({
      connectionString: container.getConnectionUri(),
    });
    await client.connect();

    const result = await client.query("SELECT name FROM items ORDER BY id");
    expect(result.rows).toEqual([{ name: "first" }, { name: "second" }]);

    await client.end();
    // }
  });

  // Chained-call and duplicate-basename prefixing is independent of Postgres major version
  it.runIf(image === IMAGES[IMAGES.length - 1]).concurrent(
    "should preserve order across repeated calls, duplicate filenames, and copied files",
    async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pg-init-scripts-"));
      try {
        const firstDir = path.join(tmpDir, "first");
        const secondDir = path.join(tmpDir, "second");
        await fs.mkdir(firstDir);
        await fs.mkdir(secondDir);

        const firstScript = path.join(firstDir, "init.sql");
        const secondScript = path.join(secondDir, "init.sql");
        const extraFile = path.join(tmpDir, "extra.txt");
        await fs.writeFile(firstScript, "CREATE TABLE events (id SERIAL PRIMARY KEY, name TEXT NOT NULL);");
        await fs.writeFile(secondScript, "INSERT INTO events (name) VALUES ('loaded');");
        await fs.writeFile(extraFile, "hello");

        await using container = await new PostgreSqlContainer(image)
          .withCopyFilesToContainer([{ source: extraFile, target: "/tmp/extra.txt" }])
          .withInitScripts(firstScript)
          .withInitScripts(secondScript)
          .start();

        const client = new Client({
          connectionString: container.getConnectionUri(),
        });
        await client.connect();

        const result = await client.query("SELECT name FROM events");
        expect(result.rows).toEqual([{ name: "loaded" }]);
        await client.end();

        const execResult = await container.exec(["cat", "/tmp/extra.txt"]);
        expect(execResult.exitCode).toBe(0);
        expect(execResult.output).toBe("hello");
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    }
  );

  it.concurrent("should validate init script paths", () => {
    const container = new PostgreSqlContainer(image);

    expect(container.withInitScripts()).toBe(container);
    expect(() => container.withInitScripts("")).toThrow("Init script path should not be empty.");
    expect(() => container.withInitScripts("   ")).toThrow("Init script path should not be empty.");
    expect(() => container.withInitScripts(CREATE_TABLE_SCRIPT, "")).toThrow("Init script path should not be empty.");
    expect(() => container.withInitScripts("/")).toThrow("Init script path must point to a file: /");
    expect(() => container.withInitScripts(".")).toThrow("Init script path must point to a file: .");
    expect(() => container.withInitScripts("..")).toThrow("Init script path must point to a file: ..");
  });
});
