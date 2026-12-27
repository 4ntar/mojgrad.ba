import { describe, expect, it } from "vitest";
import { loadConfig } from "../../config/env.ts";
import { explainGmailLoginError, gmailEnv, MAILPIT_ENV, normalizeAppPassword } from "./mail-setup.ts";

const SECRET = "abcdefghijklmnop";

describe("npm run mail:gmail (README, \"E-mail to real inboxes\")", () => {
  it("T-MAIL-09 takes an app password as Google shows it, and refuses anything else", () => {
    expect(normalizeAppPassword("abcd efgh ijkl mnop")).toBe(SECRET);
    expect(normalizeAppPassword(` ${SECRET}\t`)).toBe(SECRET);
    expect(normalizeAppPassword("abcd efgh ijkl mno")).toBeNull();
    expect(normalizeAppPassword("Moja-Lozinka-2026!")).toBeNull();
    expect(normalizeAppPassword("")).toBeNull();
  });

  it("T-MAIL-09 the saved values send through Gmail with TLS, and the API reads them back", () => {
    const env = gmailEnv("amra@gmail.com", SECRET);
    expect(env).toEqual({
      MAIL_DRIVER: "smtp",
      SMTP_HOST: "smtp.gmail.com",
      SMTP_PORT: "465",
      SMTP_SECURE: "true",
      SMTP_USER: "amra@gmail.com",
      SMTP_PASSWORD: SECRET,
      MAIL_FROM: "MojGrad.ba <amra@gmail.com>",
    });
    const config = loadConfig({ NODE_ENV: "development", APP_ORIGIN: "http://localhost:5173", DATABASE_URL: "postgresql://unused@localhost/unused", ...env });
    expect(config).toMatchObject({ SMTP_HOST: "smtp.gmail.com", SMTP_PORT: 465, SMTP_SECURE: true, mailCatcher: false, devMailboxUrl: null });
  });

  it("T-MAIL-09 going back to Mailpit leaves no login in .env", () => {
    expect(MAILPIT_ENV).toMatchObject({ SMTP_HOST: "localhost", SMTP_PORT: "1025", SMTP_SECURE: "false", SMTP_USER: "", SMTP_PASSWORD: "" });
  });

  it("T-MAIL-09 explains Gmail's refusals without repeating its reply", () => {
    const reply = "535-5.7.8 Username and Password not accepted for amra@gmail.com";
    const wrong = explainGmailLoginError({ code: "EAUTH", responseCode: 535, response: reply });
    expect(wrong).toContain("535");
    expect(wrong).not.toContain("amra@gmail.com");
    expect(explainGmailLoginError({ code: "EAUTH", responseCode: 534, response: "534-5.7.9 Application-specific password required" })).toContain(
      "not the account's normal password",
    );
    expect(explainGmailLoginError({ code: "ETIMEDOUT" })).toContain("port 465");
    expect(explainGmailLoginError(new Error("boom"))).toContain("unknown error");
  });
});

describe("the Mailpit hint (/meta devMailbox)", () => {
  const base = { APP_ORIGIN: "http://localhost:5173", DATABASE_URL: "postgresql://unused@localhost/unused", MAIL_DRIVER: "smtp" };

  it("T-MAIL-10 names Mailpit only on a development server whose e-mail stays on this machine", () => {
    expect(loadConfig({ ...base, NODE_ENV: "development", SMTP_HOST: "localhost" }).devMailboxUrl).toBe("http://localhost:8025");
    expect(loadConfig({ ...base, NODE_ENV: "development", SMTP_HOST: "127.0.0.1", MAILPIT_URL: "http://10.0.0.5:8025" }).devMailboxUrl).toBe(
      "http://10.0.0.5:8025",
    );
    expect(loadConfig({ ...base, NODE_ENV: "test", SMTP_HOST: "localhost" }).devMailboxUrl).toBeNull();
    expect(loadConfig({ ...base, NODE_ENV: "development", SMTP_HOST: "smtp-relay.brevo.com" }).devMailboxUrl).toBeNull();
    expect(loadConfig({ ...base, NODE_ENV: "development", MAIL_DRIVER: "none" }).devMailboxUrl).toBeNull();
    expect(() => loadConfig({ ...base, NODE_ENV: "development", MAILPIT_URL: "javascript:alert(1)" })).toThrow();
  });
});
