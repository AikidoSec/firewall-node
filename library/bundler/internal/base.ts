import { patchPackage } from "../../agent/hooks/instrumentation/loadHook";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findZenLibPath } from "./findZenLibPath";
import { wrapInstalledPackages } from "../../agent/wrapInstalledPackages";
import { getWrappers } from "../../agent/protect";
import { cp, mkdir } from "node:fs/promises";
import { getModuleInfoFromPath } from "../../agent/hooks/getModuleInfoFromPath";
import { getPackageVersionFromPath } from "../../agent/hooks/instrumentation/getPackageVersionFromPath";
import { transformCodeInsertSCA } from "../../agent/hooks/instrumentation/transformCodeInsertSCA";
import { getAgentVersion } from "../../helpers/getAgentVersion";

export type ZenBundlerPluginUserOptions = {
  /**
   * Whether to copy the required files to the output directory.
   * In ESM builds, the entire module is copied, while for CJS builds, only the wasm files are copied.
   * @default true
   */
  copyFiles?: boolean;
};

export type OutputFormat = "cjs" | "esm";
export type ProcessedBundlerOptions = {
  outDir?: string;
  outputFormat: OutputFormat;
};

export type BuildState = {
  importFound: boolean;
  instrumentedForSCA: Set<string>;
};

export function createBuildState(): BuildState {
  return { importFound: false, instrumentedForSCA: new Set<string>() };
}

let initialized = false;

const agentVersion = getAgentVersion();

export const fileMatchRegex = /\.(js|ts|cjs|mjs|cts|mts|jsx|tsx)$/;

export function onBuildStart() {
  if (!initialized) {
    initialized = true;

    // On first execution of bundler plugin
    wrapInstalledPackages(
      getWrappers(),
      true, // Use new instrumentation during bundling
      undefined, // serverless
      true // Is bundling process
    );

    return;
  }
}

export function transform(state: BuildState, code: string, id: string) {
  // Check whether the instrumentation import is present in the user's code
  // The import is required in CJS builds but forbidden in ESM builds
  if (
    !state.importFound &&
    !id.includes("node_modules") &&
    // We need to ignore imports of instrument/internals from within the library itself
    // As the lib is not inside the node_modules folder during unit and e2e tests
    (code.includes("@aikidosec/firewall/instrument'") ||
      code.includes('@aikidosec/firewall/instrument"'))
  ) {
    state.importFound = true;
  }

  if (id.startsWith("\0") || id.includes("?")) {
    return {
      code,
    };
  }

  const moduleInfo = getModuleInfoFromPath(id);
  if (!moduleInfo) {
    // In this case the file is not inside the node_modules folder
    return {
      code,
    };
  }

  const pkgVersion = getPackageVersionFromPath(moduleInfo.base);
  if (!pkgVersion) {
    // We don't instrument packages without a valid version
    return {
      code,
    };
  }

  const result = patchPackage(
    id,
    {
      source: code,
      format: "unambiguous",
      shortCircuit: false,
    },
    true, // Bundling mode
    moduleInfo, // Prevents double extraction of module info
    pkgVersion
  );

  let modifiedCode =
    typeof result.source === "string"
      ? result.source
      : new TextDecoder("utf-8").decode(result.source);

  // We use the base path of the module as unique identifier
  // The same package could be required from different locations with different versions
  if (!state.instrumentedForSCA.has(moduleInfo.base)) {
    state.instrumentedForSCA.add(moduleInfo.base);
    try {
      modifiedCode = transformCodeInsertSCA(
        moduleInfo.name,
        pkgVersion,
        agentVersion,
        moduleInfo.path,
        modifiedCode,
        "unambiguous"
      );
    } catch (error) {
      state.instrumentedForSCA.delete(moduleInfo.base);
      // oxlint-disable-next-line no-console
      console.warn(
        `Aikido: Failed to add package information of ${moduleInfo.name}@${pkgVersion} (${moduleInfo.path}) for SCA: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  return {
    code: modifiedCode,
  };
}

export async function onBuildEnd(
  state: BuildState,
  processedBundlerOpts: ProcessedBundlerOptions | undefined,
  userOptions: ZenBundlerPluginUserOptions | undefined
) {
  if (!processedBundlerOpts?.outputFormat) {
    throw new Error(
      "Aikido: Output format is undefined at build end. This is likely a bug in the bundler plugin."
    );
  }

  if (!processedBundlerOpts.outDir && userOptions?.copyFiles !== false) {
    throw new Error(
      "Aikido: Output directory is undefined at build end. This is likely a bug in the bundler plugin."
    );
  }

  if (processedBundlerOpts.outputFormat === "esm" && state.importFound) {
    throw new Error(
      "Aikido: Detected import of '@aikidosec/firewall/instrument' in your code while building an ESM bundle. Please remove this import and preload the library by running Node.js with the --require option instead. See our ESM documentation for more information."
    );
  }

  if (processedBundlerOpts.outputFormat === "cjs" && !state.importFound) {
    throw new Error(
      "Aikido: Missing import of '@aikidosec/firewall/instrument' in your code while building a CJS bundle. Please add this as the first line of your application's entry point file to ensure proper instrumentation."
    );
  }

  if (userOptions?.copyFiles !== false) {
    await copyFiles(processedBundlerOpts);
  }
}

async function copyFiles(processedBundlerOpts: ProcessedBundlerOptions) {
  const outDir = processedBundlerOpts?.outDir;
  if (!outDir) {
    throw new Error(
      "Aikido: outDir is undefined in copyFiles. This is likely a bug in the bundler plugin."
    );
  }

  if (!existsSync(outDir)) {
    await mkdir(outDir, { recursive: true });
  }

  const zenLibDir = findZenLibPath();

  // ESM: Copy the entire module into the output directory
  // noopengrep
  await cp(zenLibDir, join(outDir, "node_modules", "@aikidosec", "firewall"), {
    recursive: true,
  });
}
