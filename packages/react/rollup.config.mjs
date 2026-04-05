import commonjs from "@rollup/plugin-commonjs";
import resolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import { dts } from "rollup-plugin-dts";
import peerDepsExternal from "rollup-plugin-peer-deps-external";

const isProduction = process.env.NODE_ENV === "production";

const banner = `/**
 * @wurathh/player
 * React wrapper for @wurathh/player-core
 * @license MIT
 * @copyright ${new Date().getFullYear()} Wurathh
 */`;

const sharedPlugins = [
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

const jsConfig = {
  input: "src/index.ts",
  output: [
    {
      file: "dist/index.js",
      format: "esm",
      sourcemap: !isProduction,
      banner,
    },
    {
      file: "dist/index.cjs",
      format: "cjs",
      exports: "named",
      sourcemap: !isProduction,
      banner,
    },
  ],
  plugins: [...sharedPlugins, ...(isProduction ? productionPlugins : [])],
  external: ["react", "react-dom", "react/jsx-runtime", "@wurathh/player-core"],
  treeshake: {
    preset: "smallest",
    tryCatchDeoptimization: false,
    unknownGlobalSideEffects: false,
    propertyReadSideEffects: false,
  },
};

const dtsConfig = {
  input: "src/index.ts",
  output: {
    file: "dist/index.d.ts",
    format: "esm",
  },
  external: ["react", "react-dom", "react/jsx-runtime", "@wurathh/player-core"],
  plugins: [dts({ respectExternal: true })],
};

export default [jsConfig, dtsConfig];
