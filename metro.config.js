// Expo's default Metro config, plus Markdown as an asset type: Settings › Licences reads the bundled
// THIRD_PARTY_NOTICES.md as a file, so it ships with the build and its over-the-air updates unchanged.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('md');

// Broadcast mode: the app's own modules get `react-native` from src/broadcast/reactNative.tsx, which masks the text
// its components draw while Broadcast mode is on (CDXC:ScreenshotMode 2026-12-17 in that file). The shim and
// src/broadcast/rawText.ts import React Native itself; packages in node_modules are left alone.
const SHIM = path.resolve(__dirname, 'src/broadcast/reactNative.tsx');
const REAL_REACT_NATIVE = new Set([SHIM, path.resolve(__dirname, 'src/broadcast/rawText.ts')]);
const APP_SOURCE = path.resolve(__dirname, 'src') + path.sep;
const APP_ROOT_FILES = new Set([path.resolve(__dirname, 'App.tsx'), path.resolve(__dirname, 'index.ts')]);
const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = context.originModulePath;
  if (
    moduleName === 'react-native' &&
    !REAL_REACT_NATIVE.has(origin) &&
    (origin.startsWith(APP_SOURCE) || APP_ROOT_FILES.has(origin))
  ) {
    return { type: 'sourceFile', filePath: SHIM };
  }
  return upstreamResolveRequest
    ? upstreamResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
