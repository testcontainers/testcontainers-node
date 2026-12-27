import mongoose from "mongoose";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { MongoDBContainer } from "./mongodb-container";

const IMAGES = ["mongo:7.0.43", "mongo:8.3.17", getImage(__dirname)];

describe.each(IMAGES)("MongoDBContainer (%s)", { concurrent: false, timeout: 240_000 }, (image) => {
  it.concurrent("should connect", async () => {
    // connectMongo {
    await using container = await new MongoDBContainer(image).start();

    const db = await mongoose.createConnection(container.getConnectionString(), { directConnection: true }).asPromise();

    const obj = { value: 1 };
    const collection = db.collection("test");
    await collection.insertOne(obj);

    const result = await collection.findOne({ value: 1 });
    expect(result).toEqual(obj);

    await db.close();
    // }
  });

  it.concurrent("should connect with credentials", async () => {
    // connectWithCredentials {
    await using container = await new MongoDBContainer(image)
      .withUsername("customUsername")
      .withPassword("customPassword")
      .start();
    // }

    const db = await mongoose.createConnection(container.getConnectionString(), { directConnection: true }).asPromise();

    const result = await db.collection("test").insertOne({ title: "test" });
    const resultId = result.insertedId.toString();
    expect(resultId).toBeTruthy();

    const rsStatus = await db.db?.admin().replSetGetStatus();
    expect(rsStatus?.set).toBe("rs0");

    await db.close();
  });

  it.concurrent("should connect with credentials containing URL special characters", async () => {
    await using container = await new MongoDBContainer(image)
      .withUsername("custom@User")
      .withPassword("p@ss/w:rd%40")
      .start();

    const db = await mongoose.createConnection(container.getConnectionString(), { directConnection: true }).asPromise();

    const obj = { value: 1 };
    const collection = db.collection("test");
    await collection.insertOne(obj);

    const result = await collection.findOne({ value: 1 });
    expect(result).toEqual(obj);

    await db.close();
  });

  it.concurrent("should start when credentials contain shell characters", async () => {
    await using container = await new MongoDBContainer(image)
      .withUsername("us;er")
      .withPassword("-p&$ss 'word")
      .start();

    const db = await mongoose.createConnection(container.getConnectionString(), { directConnection: true }).asPromise();

    const obj = { value: 1 };
    const collection = db.collection("test");
    await collection.insertOne(obj);

    const result = await collection.findOne({ value: 1 });
    expect(result).toEqual(obj);

    await db.close();
  });
});
