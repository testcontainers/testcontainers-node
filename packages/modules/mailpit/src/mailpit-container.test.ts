import nodemailer from "nodemailer";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { MailpitContainer } from "./mailpit-container";

const IMAGE = getImage(__dirname);

interface MessagesResponse {
  total: number;
  messages: { Subject: string; To: { Address: string }[] }[];
}

describe("MailpitContainer", { timeout: 180_000 }, () => {
  it("should capture a sent email", async () => {
    // mailpitSendAndRead {
    await using container = await new MailpitContainer(IMAGE).start();

    const transport = nodemailer.createTransport({
      host: container.getHost(),
      port: container.getSmtpPort(),
      secure: false,
    });
    await transport.sendMail({
      from: "sender@example.com",
      to: "recipient@example.com",
      subject: "Hello",
      text: "Hello from Testcontainers",
    });

    const response = await fetch(`${container.getHttpUrl()}/api/v1/messages`);
    const { messages } = (await response.json()) as MessagesResponse;
    expect(messages).toHaveLength(1);
    expect(messages[0].Subject).toBe("Hello");
    expect(messages[0].To[0].Address).toBe("recipient@example.com");
    // }
  });

  it("should require SMTP authentication when configured", async () => {
    // mailpitWithSmtpAuth {
    await using container = await new MailpitContainer(IMAGE).withSmtpAuth("user", "secret").start();

    const transport = nodemailer.createTransport({
      host: container.getHost(),
      port: container.getSmtpPort(),
      secure: false,
      auth: { user: "user", pass: "secret" },
    });
    // }

    await transport.sendMail({ from: "a@example.com", to: "b@example.com", subject: "Auth", text: "ok" });

    const wrongTransport = nodemailer.createTransport({
      host: container.getHost(),
      port: container.getSmtpPort(),
      secure: false,
      auth: { user: "user", pass: "wrong" },
    });
    await expect(
      wrongTransport.sendMail({ from: "a@example.com", to: "b@example.com", subject: "Nope", text: "no" })
    ).rejects.toThrow();

    const response = await fetch(`${container.getHttpUrl()}/api/v1/messages`);
    const { total } = (await response.json()) as MessagesResponse;
    expect(total).toBe(1);
  });

  it("should reject invalid SMTP credentials", () => {
    expect(() => new MailpitContainer(IMAGE).withSmtpAuth("", "secret")).toThrow(
      "Mailpit SMTP username and password must not be empty"
    );
    expect(() => new MailpitContainer(IMAGE).withSmtpAuth("a:b", "secret")).toThrow(
      "Mailpit SMTP username must not contain ':'"
    );
  });
});
