import {
  type BuildState,
  createBuildState,
  type ProcessedBundlerOptions,
  type OutputFormat,
  type ZenBundlerPluginUserOptions,
  onBuildStart,
  onBuildEnd,
  transform,
  fileMatchRegex,
} from "../base";
import type {
  OutputOptions as RolldownOutputOptions,
  InputOptions as RolldownInputOptions,
  RolldownPlugin,
} from "rolldown";

export function zenRolldownPlugin(
  userOptions?: ZenBundlerPluginUserOptions
): RolldownPlugin {
  let state: BuildState = createBuildState();
  let processedBundlerOpts: ProcessedBundlerOptions | undefined;

  return {
    name: "zen-rolldown-plugin",
    buildStart: () => {
      state = createBuildState();
      onBuildStart();
    },
    buildEnd: async (error) => {
      if (error) {
        // The build already failed, don't hide the real error
        return;
      }
      await onBuildEnd(state, processedBundlerOpts, userOptions);
    },
    transform: {
      filter: {
        id: fileMatchRegex,
      },
      handler(code, id) {
        const result = transform(state, code, id);

        if (result.code === code) {
          // Keep original source code and source map
          return null;
        }

        return {
          code: result.code,
          // We don't generate source maps for instrumented code. An empty map
          // tells the bundler we know about it
          map: { mappings: "" },
        };
      },
    },
    options: (rolldownOptions) => {
      processRolldownInputOptions(rolldownOptions, "rolldown");
    },
    outputOptions: (outputOptions) => {
      processedBundlerOpts = processRolldownOutputOptions(
        outputOptions,
        "rolldown",
        userOptions
      );
    },
  };
}

export function processRolldownInputOptions(
  options: RolldownInputOptions & {
    output?: RolldownOutputOptions;
  },
  bundler: "rolldown" | "rollup"
): void {
  if (!options.external) {
    options.external = [/^@aikidosec\/firewall(\/|$)/];
  } else if (Array.isArray(options.external)) {
    options.external.push(/^@aikidosec\/firewall(\/|$)/);
  } else {
    throw new Error(
      `Aikido: ${bundler} external option needs to be an array or undefined.`
    );
  }
}

export function processRolldownOutputOptions(
  options: RolldownOutputOptions,
  bundler: "rolldown" | "rollup",
  userOptions: ZenBundlerPluginUserOptions | undefined
): ProcessedBundlerOptions {
  const outputFormat = getModuleFormat(options.format, bundler);

  if (!options.dir && userOptions?.copyFiles !== false) {
    throw new Error(
      `Aikido: ${bundler} output directory is not specified. Please set the 'output.dir' option in your ${bundler} config.`
    );
  }

  return {
    outputFormat,
    outDir: options.dir,
  };
}

function getModuleFormat(
  format: RolldownOutputOptions["format"],
  bundler: "rolldown" | "rollup"
): OutputFormat {
  if (!format) {
    return "esm"; // Default to ESM if format is not specified
  }

  switch (format) {
    case "cjs":
    case "commonjs":
      return "cjs";
    case "esm":
    case "es":
    case "module":
      return "esm";
    default:
      throw new Error(
        `Aikido: ${bundler} output format is set to unsupported value '${format}'. Please set it to 'cjs' or 'esm'.`
      );
  }
}
