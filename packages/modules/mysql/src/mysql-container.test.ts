import path from "node:path";
import { createConnection } from "mysql2/promise";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { MySqlContainer } from "./mysql-container";

const IMAGES = ["mysql:8.4.13", "mysql:9.7.4", getImage(__dirname)];
const CREATE_TABLE_SCRIPT = path.resolve(__dirname, "test-init-scripts/z-create-table.sql");
const INSERT_ROWS_SCRIPT = path.resolve(__dirname, "test-init-scripts/a-insert-rows.sql");

describe.each(IMAGES)("MySqlContainer (%s)", { concurrent: false, timeout: 240_000 }, (image) => {
  it.concurrent("should connect and execute query", async () => {
    // mysqlConnect {
    await using container = await new MySqlContainer(image).start();

    const client = await createConnection({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getUserPassword(),
      allowPublicKeyRetrieval: true,
    });

    const [rows] = await client.execute("SELECT 1 as res");
    expect(rows).toEqual([{ res: 1 }]);

    await client.end();
    // }
  });

  it.concurrent("should work with database URI", async () => {
    // mysqlUriConnect {
    const username = "testUser";
    const password = "testPassword";
    const database = "testDB";

    await using container = await new MySqlContainer(image)
      .withUsername(username)
      .withUserPassword(password)
      .withDatabase(database)
      .start();

    expect(container.getConnectionUri()).toEqual(
      `mysql://${username}:${password}@${container.getHost()}:${container.getPort()}/${database}`
    );

    await using rootContainer = await new MySqlContainer(image)
      .withRootPassword(password)
      .withDatabase(database)
      .start();

    expect(rootContainer.getConnectionUri(true)).toEqual(
      `mysql://root:${password}@${rootContainer.getHost()}:${rootContainer.getPort()}/${database}`
    );
    // }
  });

  it.concurrent("should set database", async () => {
    // mysqlSetDatabase {
    await using container = await new MySqlContainer(image).withDatabase("customDatabase").start();

    const client = await createConnection({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getUserPassword(),
      allowPublicKeyRetrieval: true,
    });

    const [rows] = await client.execute("SELECT DATABASE() as res");
    expect(rows).toEqual([{ res: "customDatabase" }]);

    await client.end();
    // }
  });

  it.concurrent("should run init scripts in the order given", async () => {
    // mysqlInitScripts {
    await using container = await new MySqlContainer(image)
      .withInitScripts(CREATE_TABLE_SCRIPT, INSERT_ROWS_SCRIPT)
      .start();

    const client = await createConnection({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getUserPassword(),
      allowPublicKeyRetrieval: true,
    });

    const [rows] = await client.execute("SELECT name FROM items");
    expect(rows).toEqual([{ name: "first" }]);

    await client.end();
    // }
  });

  it.concurrent("should keep the order of init scripts across calls", async () => {
    await using container = await new MySqlContainer(image)
      .withInitScripts(CREATE_TABLE_SCRIPT)
      .withInitScripts(INSERT_ROWS_SCRIPT)
      .start();

    const result = await container.executeQuery("SELECT name FROM items", ["--database", container.getDatabase()]);
    expect(result).toEqual(expect.stringContaining("name\nfirst\n"));
  });

  // mysqlSetUsername {
  it.concurrent("should set username", async () => {
    await using container = await new MySqlContainer(image).withUsername("customUsername").start();

    const client = await createConnection({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getUserPassword(),
      allowPublicKeyRetrieval: true,
    });

    const [rows] = await client.execute("SELECT CURRENT_USER() as res");
    expect(rows).toEqual([{ res: "customUsername@%" }]);

    await client.end();
  });
  // }

  it.concurrent("should execute a query and return the result", async () => {
    // mysqlExecuteQuery {
    await using container = await new MySqlContainer(image).start();

    const result = await container.executeQuery("SELECT 1 as res");
    expect(result).toEqual(expect.stringContaining("res\n1\n"));
    // }
  });

  it.concurrent("should execute a query as root user", async () => {
    await using container = await new MySqlContainer(image).withUsername("customUsername").start();

    // Test non-root user
    const queryResult = await container.executeQuery("SELECT CURRENT_USER() as user");
    expect(queryResult).toEqual(expect.stringContaining("user\ncustomUsername"));

    // Test root user
    const rootQueryResult = await container.executeQuery("SELECT CURRENT_USER() as user", [], true);
    expect(rootQueryResult).toEqual(expect.stringContaining("user\nroot"));
  });

  it.concurrent("should work with restarted container", async () => {
    await using container = await new MySqlContainer(image).start();
    await container.restart();

    const client = await createConnection({
      host: container.getHost(),
      port: container.getPort(),
      database: container.getDatabase(),
      user: container.getUsername(),
      password: container.getUserPassword(),
      allowPublicKeyRetrieval: true,
    });

    const [rows] = await client.execute("SELECT 1 as res");
    expect(rows).toEqual([{ res: 1 }]);

    await client.end();
  });
});
