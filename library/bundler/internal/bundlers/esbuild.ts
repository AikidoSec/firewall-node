import type {
  BuildOptions,
  Plugin as EsbuildPlugin,
  OnLoadArgs,
  OnLoadResult,
} from "esbuild";
import {
  type BuildState,
  createBuildState,
  fileMatchRegex,
  onBuildEnd,
  onBuildStart,
  transform,
  type ProcessedBundlerOptions,
  type ZenBundlerPluginUserOptions,
} from "../base";
import { findZenLibPath } from "../findZenLibPath";
import { join } from "node:path";
import { readFile } from "node:fs/promises";

export function zenEsbuildPlugin(
  userOptions?: ZenBundlerPluginUserOptions
): EsbuildPlugin {
  return {
    name: "zen-esbuild-plugin",
    setup(build) {
      let state: BuildState = createBuildState();
      const processedBundlerOpts = processEsbuildOptions(
        build.initialOptions,
        userOptions
      );

      build.onStart(() => {
        state = createBuildState();
        onBuildStart();
      });
      build.onEnd(async (result) => {
        if (result.errors.length > 0) {
          // The build already failed, don't hide the real error
          return;
        }
        await onBuildEnd(state, processedBundlerOpts, userOptions);
      });

      build.onLoad({ filter: fileMatchRegex, namespace: "file" }, (args) =>
        onLoad(state, args)
      );
    },
  };
}

async function onLoad(
  state: BuildState,
  args: OnLoadArgs
): Promise<OnLoadResult | undefined> {
  // noopengrep
  const fileContent = await readFile(args.path, "utf-8");

  const result = transform(state, fileContent, args.path);

  if (result.code === fileContent) {
    // Nothing was instrumented (e.g. user code): let esbuild or other
    // plugins load the file so we don't pre-empt their onLoad handlers.
    return undefined;
  }

  return {
    contents: result.code,
    // "default" makes esbuild pick the loader by file extension, which
    // respects the user's `loader` option (e.g. { ".js": "jsx" }).
    loader: "default",
  };
}

export function processEsbuildOptions(
  options: BuildOptions,
  userOptions: ZenBundlerPluginUserOptions | undefined
): ProcessedBundlerOptions {
  if (!options.format) {
    throw new Error(
      "Aikido: esbuild output format is undefined. Please set it to 'cjs' or 'esm' explicitly in your esbuild config."
    );
  }

  if (options.format !== "cjs" && options.format !== "esm") {
    throw new Error(
      `Aikido: esbuild output format is set to unsupported value '${options.format}'. Please set it to 'cjs' or 'esm'.`
    );
  }

  const outputFormat = options.format;

  if (!options.bundle) {
    throw new Error(
      "Aikido: esbuild bundling is not enabled. You do not need to use the Aikido esbuild plugin if you are not bundling your application. Please remove the plugin from your esbuild config."
    );
  }

  if (options.packages === "external") {
    throw new Error(
      "Aikido: esbuild 'packages' option is set to 'external'. You do not need to use the Aikido esbuild plugin if you are externalizing all packages. Please remove the plugin from your esbuild config."
    );
  }

  if (!options.external) {
    options.external = ["@aikidosec/firewall"];
  } else if (Array.isArray(options.external)) {
    if (!options.external.includes("@aikidosec/firewall")) {
      options.external.push("@aikidosec/firewall");
    }
  } else {
    throw new Error(
      "Aikido: esbuild external option needs to be an array or undefined."
    );
  }

  if (outputFormat === "esm") {
    const injectPath = join(
      findZenLibPath(),
      "bundler",
      "internal",
      "shim.mjs"
    );
    if (!options.inject) {
      options.inject = [injectPath];
    } else if (Array.isArray(options.inject)) {
      options.inject.push(injectPath);
    } else {
      throw new Error("Aikido: esbuild inject option is not an array");
    }
  }

  if (!options.outdir && userOptions?.copyFiles !== false) {
    throw new Error(
      "Aikido: esbuild outdir is not set. Please set the outdir option in your esbuild config."
    );
  }

  return {
    outputFormat,
    outDir: options.outdir,
  };
}
