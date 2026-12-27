// Where e-mail goes on this machine (npm run mail:gmail / mail:mailpit, README "E-mail to real inboxes"): the .env
// values for each target, the shape of a Google app password and what Gmail's refusals mean. The script itself
// (scripts/mail-setup.ts) only asks, checks the login and writes.
import { z } from "zod";

/** Gmail's SMTP server with TLS from the start (port 465). */
export const GMAIL_SMTP = { host: "smtp.gmail.com", port: 465, secure: true } as const;

export const isEmailAddress = (value: string) => z.email().safeParse(value).success;

/** Google shows an app password as four groups of four letters; the login takes the 16 characters without spaces. */
export function normalizeAppPassword(input: string): string | null {
  const compact = input.replace(/\s+/g, "");
  return /^[A-Za-z0-9]{16}$/.test(compact) ? compact : null;
}

/** Gmail sends: the account's address is the sender recipients see, under the name MojGrad.ba. */
export function gmailEnv(address: string, appPassword: string): Record<string, string> {
  return {
    MAIL_DRIVER: "smtp",
    SMTP_HOST: GMAIL_SMTP.host,
    SMTP_PORT: String(GMAIL_SMTP.port),
    SMTP_SECURE: "true",
    SMTP_USER: address,
    SMTP_PASSWORD: appPassword,
    MAIL_FROM: `MojGrad.ba <${address}>`,
  };
}

/** Back to Mailpit (docker compose), as in .env.example: the Gmail login leaves .env. */
export const MAILPIT_ENV: Record<string, string> = {
  MAIL_DRIVER: "smtp",
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_SECURE: "false",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "MojGrad.ba <no-reply@mojgrad.local>",
};

/** What a failed Gmail login means, from nodemailer's error. Never repeats the reply: it can echo the login. */
export function explainGmailLoginError(err: unknown): string {
  const e = (err ?? {}) as { code?: unknown; responseCode?: unknown; response?: unknown };
  const reply = typeof e.response === "string" ? e.response : "";
  if (e.code === "EAUTH" && (e.responseCode === 534 || reply.includes("5.7.9"))) {
    return "Google wants an app password here, not the account's normal password (534 5.7.9). Create one at https://myaccount.google.com/apppasswords.";
  }
  if (e.code === "EAUTH") {
    return "Google did not accept the address and app password (535). Check the address, or create a new app password: app passwords need 2-Step Verification, and changing the Google password revokes them.";
  }
  if (["ETIMEDOUT", "ECONNECTION", "ESOCKET", "EDNS", "ECONNREFUSED", "ECONNRESET"].includes(String(e.code))) {
    return `Could not reach ${GMAIL_SMTP.host} on port ${GMAIL_SMTP.port} (${String(e.code)}): check the internet connection, or whether a firewall or VPN blocks that port.`;
  }
  const what = [e.code, e.responseCode].filter((v) => typeof v === "string" || typeof v === "number").join(" ");
  return `The login with Gmail failed (${what || "unknown error"}).`;
}

/** The test e-mail: Bosnian, like every e-mail from MojGrad.ba. */
export function testEmail(address: string) {
  return {
    from: `MojGrad.ba <${address}>`,
    to: address,
    subject: "Probni e-mail s MojGrad.ba",
    text: [
      "Zdravo,",
      "",
      "ovo je probni e-mail s MojGrad.ba na tvom računaru. Ako ga čitaš, slanje radi: e-mailovi za potvrdu adrese i novu lozinku sada stižu u prave e-mail sandučiće.",
      "",
      "Ponovo pokreni API (npm run dev) da počne slati preko Gmaila.",
      "",
      "MojGrad.ba",
    ].join("\n"),
  };
}
