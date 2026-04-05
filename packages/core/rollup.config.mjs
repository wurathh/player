import commonjs from "@rollup/plugin-commonjs";
import resolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import { dts } from "rollup-plugin-dts";
import peerDepsExternal from "rollup-plugin-peer-deps-external";
import postcss from "rollup-plugin-postcss";

const isProduction = process.env.NODE_ENV === "production";

const banner = `/**
 * @wurathh/player-core
 * Vanilla TypeScript build for WPlayer core
 * @license MIT
 * @copyright ${new Date().getFullYear()} Wurathh
 */`;

const createSharedPlugins = ({ extractCss = false } = {}) => [
  peerDepsExternal(),
  resolve({
    browser: true,
    preferBuiltins: false,
  }),
  commonjs(),
  typescript({
    tsconfig: "./tsconfig.json",
    declaration: false,
    sourceMap: !isProduction,
    inlineSources: !isProduction,
    exclude: ["**/*.test.*", "**/*.spec.*"],
  }),
  postcss({
    extract: extractCss ? "wplyr.css" : false,
    modules: false,
    minimize: isProduction,
    use: {
      sass: {
        silenceDeprecations: ["legacy-js-api"],
      },
    },
    sourceMap: !isProduction,
  }),
];

const productionPlugins = [
  terser({
    module: true,
    toplevel: true,
    compress: {
      passes: 2,
      drop_console: true,
      drop_debugger: true,
      pure_funcs: ["console.log", "console.info"],
    },
    format: {
      comments: false,
      preamble: banner,
    },
  }),
];

const createJsConfig = ({ input, esmFile, cjsFile, extractCss = false }) => ({
  input,
  output: [
    {
      file: esmFile,
      format: "esm",
      sourcemap: !isProduction,
      banner,
    },
    {
      file: cjsFile,
      format: "cjs",
      sourcemap: !isProduction,
      exports: "named",
      banner,
    },
  ],
  plugins: [...createSharedPlugins({ extractCss }), ...(isProduction ? productionPlugins : [])],
  external: ["tty", "os", "util", "fs", "path", "stream", "buffer"],
  treeshake: {
    preset: "smallest",
    moduleSideEffects: ["**/*.css", "**/*.scss"],
    tryCatchDeoptimization: false,
    unknownGlobalSideEffects: false,
    propertyReadSideEffects: false,
  },
});

const coreJsConfig = createJsConfig({
  input: "src/index.ts",
  esmFile: "dist/index.js",
  cjsFile: "dist/index.cjs",
  extractCss: true,
});

const hlsJsConfig = createJsConfig({
  input: "src/hls.ts",
  esmFile: "dist/hls.js",
  cjsFile: "dist/hls.cjs",
});

const dtsConfig = {
  input: "src/public-api.ts",
  output: {
    file: "dist/index.d.ts",
    format: "esm",
  },
  plugins: [dts({ respectExternal: true })],
};

export default [coreJsConfig, hlsJsConfig, dtsConfig];
