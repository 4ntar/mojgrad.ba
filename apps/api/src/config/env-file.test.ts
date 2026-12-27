import { describe, expect, it } from "vitest";
import { formatEnvValue, setEnvValues } from "./env-file.ts";

describe("editing .env for the setup scripts (npm run mail:gmail)", () => {
  it("T-MAIL-08 changes values in place and keeps comments, order, other keys and CRLF", () => {
    const before = ["# ---- mail", "MAIL_DRIVER=smtp", "SMTP_HOST=localhost", "# SMTP_HOST=smtp.gmail.com", "SMTP_USER=", "WAQI_TOKEN=keep-me", ""].join("\r\n");
    const after = setEnvValues(before, { SMTP_HOST: "smtp.gmail.com", SMTP_USER: "amra@gmail.com" });
    expect(after).toBe(["# ---- mail", "MAIL_DRIVER=smtp", "SMTP_HOST=smtp.gmail.com", "# SMTP_HOST=smtp.gmail.com", "SMTP_USER=amra@gmail.com", "WAQI_TOKEN=keep-me", ""].join("\r\n"));
  });

  it("T-MAIL-08 adds missing keys at the end under the header, and gives every duplicate the new value", () => {
    expect(setEnvValues("A=1\nSMTP_PORT=1025\nSMTP_PORT=2525\n", { SMTP_PORT: "465", SMTP_SECURE: "true" }, "# ---- mail")).toBe(
      "A=1\nSMTP_PORT=465\nSMTP_PORT=465\n\n# ---- mail\nSMTP_SECURE=true\n",
    );
    expect(setEnvValues("", { SMTP_USER: "" })).toBe("SMTP_USER=\n");
    // A key that only starts the same way is another key.
    expect(setEnvValues("SMTP_HOST_X=1", { SMTP_HOST: "h" })).toBe("SMTP_HOST_X=1\n\nSMTP_HOST=h\n");
  });

  it("T-MAIL-08 quotes values the parser would cut, and refuses what it could not read back", () => {
    expect(formatEnvValue("MojGrad.ba <amra@gmail.com>")).toBe('"MojGrad.ba <amra@gmail.com>"');
    expect(formatEnvValue("abcdefghijklmnop")).toBe("abcdefghijklmnop");
    expect(formatEnvValue("a#b")).toBe('"a#b"');
    expect(formatEnvValue("")).toBe("");
    expect(() => formatEnvValue('a"b')).toThrow();
    expect(() => formatEnvValue("a\\nb")).toThrow();
    expect(() => formatEnvValue("a\nb")).toThrow();
    expect(() => setEnvValues("", { "bad key": "x" })).toThrow();
  });
});
