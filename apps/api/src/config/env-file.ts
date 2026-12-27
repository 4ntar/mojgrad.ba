// Changes values in a dotenv file for the setup scripts (npm run mail:gmail): line by line, so the comments, the
// order and every other key stay as they were. Never logs a value: the file holds secrets.

const KEY = /^[A-Z][A-Z0-9_]*$/;

/** A value as Node's --env-file reads it back: quoted when it has spaces or characters the parser would cut. */
export function formatEnvValue(value: string): string {
  // Inside double quotes Node turns \n into a line break, so a backslash could not come back as written.
  if (/["\\\r\n]/.test(value)) throw new Error("Values with a double quote, a backslash or a line break are not supported");
  return value === "" || /^[^\s#'`]+$/.test(value) ? value : `"${value}"`;
}

/**
 * Sets each key. Every active `KEY=…` line takes the new value (a later duplicate would win otherwise); commented
 * lines (`# KEY=…`) stay as they are. Keys the file lacks go at the end, under `header` if one is given.
 */
export function setEnvValues(text: string, values: Record<string, string>, header?: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const endsWithEol = /\r?\n$/.test(text);
  const lines = text === "" ? [] : text.split(/\r?\n/);
  if (endsWithEol) lines.pop();
  const missing: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (!KEY.test(key)) throw new Error(`Not an environment variable name: ${key}`);
    const line = `${key}=${formatEnvValue(value)}`;
    const active = new RegExp(`^[ \\t]*${key}[ \\t]*=`);
    let found = false;
    for (let i = 0; i < lines.length; i++) {
      if (active.test(lines[i]!)) {
        lines[i] = line;
        found = true;
      }
    }
    if (!found) missing.push(line);
  }
  if (missing.length > 0) {
    if (lines.length > 0 && lines[lines.length - 1]!.trim() !== "") lines.push("");
    if (header) lines.push(header);
    lines.push(...missing);
  }
  return lines.join(eol) + (endsWithEol || missing.length > 0 ? eol : "");
}
