# Mailpit

## Install

```bash
npm install @testcontainers/mailpit --save-dev
```

## Examples

These examples use the following libraries:

- [nodemailer](https://www.npmjs.com/package/nodemailer)

        npm install nodemailer

Choose an image from the [container registry](https://hub.docker.com/r/axllent/mailpit) and substitute `IMAGE`.

### Send and read an email

<!--codeinclude-->
[](../../packages/modules/mailpit/src/mailpit-container.test.ts) inside_block:mailpitSendAndRead
<!--/codeinclude-->

### With SMTP authentication

<!--codeinclude-->
[](../../packages/modules/mailpit/src/mailpit-container.test.ts) inside_block:mailpitWithSmtpAuth
<!--/codeinclude-->
