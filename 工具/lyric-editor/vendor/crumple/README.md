# Crumple Stage

`stage.min.js` is built from [Crumple v1.0.0](https://github.com/devAndreotti/crumple/tree/v1.0.0), commit `3c431d339445a3d365a5930adfca9963fd32893f`, with [runtime-paper.patch](runtime-paper.patch). See [LICENSE](LICENSE).

The patch lets NeoZouLyricBook pass the two Canvas surfaces and sheet dimensions to Stage. It generates the paper grain at runtime and softens the lighting. The build contains no demo pictures or prebuilt paper textures.

To regenerate from that tag after applying the patch, run `npm ci --ignore-scripts`, then:

```sh
./node_modules/.bin/esbuild src/stage.js --bundle --target=es2020 --format=iife --minify --global-name=LyricCrumple --banner:js='/*! Crumple v1.0.0 by Ricardo Andreotti Gonçalves, MIT. See LICENSE. Modified for NeoZouLyricBook. */' --outfile=stage.min.js
```
