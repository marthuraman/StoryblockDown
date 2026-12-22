import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { pathToFileURL } from "node:url";

const NAME_PATTERN = /^[\w.-]{1,64}$/;

/** Returns the SHA-256 hex digest stored in ACCESS_KEYS for an access key. */
export function hashAccessKey(accessKey) {
  return createHash("sha256").update(accessKey).digest("hex");
}

/** Builds the `name:hash` entry the server expects in ACCESS_KEYS. */
export function accessKeyEntry(name, accessKey) {
  if (!NAME_PATTERN.test(name)) {
    throw new Error("Name must be 1-64 characters: letters, numbers, underscores, dots or dashes.");
  }
  return `${name}:${hashAccessKey(accessKey)}`;
}

/** Creates a fresh, high-entropy access key. */
export function generateAccessKey() {
  return randomBytes(32).toString("base64url");
}

async function readName(argv) {
  const named = argv[argv.indexOf("--name") + 1];
  const positional = argv.find((arg) => !arg.startsWith("-"));
  const provided = named ?? positional;
  if (provided) return provided;

  if (!stdin.isTTY) {
    throw new Error("Pass a name, for example: npm run access-key -- alice");
  }

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question("Name for this access key: ")).trim();
  } finally {
    rl.close();
  }
}

async function main() {
  const name = await readName(process.argv.slice(2));
  const accessKey = generateAccessKey();
  const entry = accessKeyEntry(name, accessKey);

  console.log(`Access key for ${name}:`);
  console.log(accessKey);
  console.log("");
  console.log("Add this entry to ACCESS_KEYS:");
  console.log(entry);
  console.log("");
  console.log(
    "Give the access key itself to the named person. Only the hash above belongs in env vars.",
  );
  console.log("Replacing or removing the entry ends that person's existing sessions.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
