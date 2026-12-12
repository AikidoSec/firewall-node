import { createRequire } from "node:module";
import { join } from "node:path";
import { getLibraryRoot } from "./getLibraryRoot";
import { isMusl } from "./isMusl";

type Redactor = {
  redactText(text: string): Promise<string>;
};

let redactor: Promise<Redactor> | undefined;

function createRedactor(): Promise<Redactor> {
  if (isMusl()) {
    throw new Error("Betterleaks is unavailable");
  }

  const root = getLibraryRoot();
  const addon = createRequire(join(root, "package.json"))(
    join(
      root,
      "betterleaks",
      `betterleaks-${process.platform}-${process.arch}.node`
    )
  ) as {
    createRedactor(options: string): Promise<Redactor>;
  };

  return addon.createRedactor(JSON.stringify({ workers: 1 }));
}

export async function redactText(text: string): Promise<string> {
  redactor ??= Promise.resolve().then(createRedactor);
  return (await redactor).redactText(text);
}
