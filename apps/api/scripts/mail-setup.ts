// Where the API's e-mail goes on this machine (README, "E-mail to real inboxes").
//   npm run mail:gmail     asks for a Gmail address and an app password (hidden while typed), checks the login with
//                          Google and only then writes both into the repository's .env; then offers a test e-mail.
//   npm run mail:mailpit   back to Mailpit (docker compose): e-mail stays on this machine and the login leaves .env.
//   --file=<path>          another env file instead of the repository's .env.
// Nothing here prints the app password. The API reads .env when it starts, so restart it afterwards.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";
import { setEnvValues } from "../src/config/env-file.ts";
import {
  explainGmailLoginError,
  GMAIL_SMTP,
  gmailEnv,
  isEmailAddress,
  MAILPIT_ENV,
  normalizeAppPassword,
  testEmail,
} from "../src/core/mail/mail-setup.ts";

const fileArg = process.argv.find((a) => a.startsWith("--file="))?.slice("--file=".length);
const envFile = fileArg || fileURLToPath(new URL("../../../.env", import.meta.url));
const mode = process.argv[2];

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

// One line reader for every question (lines typed ahead or piped in wait in its queue). While `muted`, the
// terminal echo is dropped, so the app password never shows on screen or in the terminal's scrollback.
let muted = false;
const echo = new Writable({
  write(chunk, _encoding, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const terminal = Boolean(process.stdin.isTTY);
const rl = createInterface({ input: process.stdin, output: echo, terminal });
rl.on("SIGINT", () => {
  process.stdout.write("\n");
  process.exit(130);
});
const lines = rl[Symbol.asyncIterator]();
const nextLine = async () => {
  const next = await lines.next();
  return next.done ? "" : String(next.value);
};

async function askLine(question: string): Promise<string> {
  rl.setPrompt(question);
  rl.prompt();
  return nextLine();
}

async function askHidden(question: string): Promise<string> {
  if (!terminal) console.log("(This terminal cannot hide what you type.)");
  process.stdout.write(question);
  muted = true;
  try {
    return await nextLine();
  } finally {
    muted = false;
    if (terminal) process.stdout.write("\n");
  }
}

if (mode !== "gmail" && mode !== "mailpit") stop("Usage: npm run mail:gmail | npm run mail:mailpit");
if (!existsSync(envFile)) stop(`No env file at ${envFile}. Copy .env.example to .env in the repository root first, then run this again.`);

if (mode === "mailpit") {
  writeFileSync(envFile, setEnvValues(readFileSync(envFile, "utf8"), MAILPIT_ENV));
  console.log("Done: e-mail goes to Mailpit on this machine again (http://localhost:8025), and no Gmail login is left in .env.");
  console.log("Restart the API (stop npm run dev and start it again) so it reads the new .env.");
  process.exit(0);
}

console.log("Verification and password e-mails to real inboxes, sent from your Gmail account.");
console.log("You need an app password: in your Google account turn on 2-Step Verification, then create one at");
console.log("https://myaccount.google.com/apppasswords (any name, e.g. MojGrad). The normal Google password does not work here.\n");

const address = (await askLine("Gmail address: ")).trim();
if (!isEmailAddress(address)) stop("That is not an e-mail address. Nothing changed.");
const appPassword = normalizeAppPassword(
  await askHidden(`App password (16 letters${terminal ? ", hidden as you type" : ""}; spaces do not matter): `),
);
if (!appPassword) stop("An app password has 16 letters (Google shows them as four groups of four). Nothing changed.");

console.log(`Checking the login with ${GMAIL_SMTP.host}…`);
const transport = nodemailer.createTransport({
  ...GMAIL_SMTP,
  auth: { user: address, pass: appPassword },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
});
try {
  await transport.verify();
} catch (err) {
  stop(`${explainGmailLoginError(err)}\nNothing changed.`);
}

const day = new Date().toISOString().slice(0, 10);
writeFileSync(
  envFile,
  setEnvValues(readFileSync(envFile, "utf8"), gmailEnv(address, appPassword), `# ---- mail: Gmail (npm run mail:gmail on ${day}). Never commit .env.`),
);
console.log(`Google accepted the login. Saved in .env: e-mail now goes out from ${address}.`);

const answer = (await askLine(`Send a test e-mail to ${address} now? [Y/n] `)).trim().toLowerCase();
if (answer === "" || answer.startsWith("y") || answer.startsWith("d")) {
  try {
    await transport.sendMail(testEmail(address));
    console.log(`Sent. It should be in the inbox of ${address} within a minute (with Gmail, a message to yourself also shows under "Sent").`);
  } catch (err) {
    console.error(`The test e-mail failed: ${explainGmailLoginError(err)}`);
  }
}
transport.close();
rl.close();
console.log("Restart the API (stop npm run dev and start it again) so it reads the new .env.");
console.log("To go back to Mailpit later: npm run mail:mailpit");
