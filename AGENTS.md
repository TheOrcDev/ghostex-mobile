# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing any code.

# Before you merge

No check runs on a pull request here, so run these yourself on the branch with `main` merged in, and merge only when both pass:

```sh
bunx tsc --noEmit
bun test          # the whole suite, about 25 seconds
```

A test that fails on `main` too still blocks: fix it, or tell the user which change broke it. `bun test` first loads `test/setup.ts` (`bunfig.toml`), the stand-ins for React Native, Expo and the native packages. A new native package gets its stand-in there, not in one test file. Don't add a `test` script to `package.json`: that file counts as native code, so any change to it cuts installed phones off from over-the-air updates (`scripts/ota-runtime-version.js`).

The runtime check for over-the-air updates is in the main repo's `ai/phone-apps.md`.
