/**
 * Android WebView container props and renderer-crash recovery for `RemoteScreenScreen`.
 *
 * Page-level touch, selection, and context-menu hardening lives natively in the viewer page;
 * this module sets only Android `<WebView>` native container properties.
 */

import { Platform } from 'react-native';
import type { WebViewProps } from 'react-native-webview';

export type RemoteScreenAndroidWebViewOptions = {
  /** Called if Android's WebView renderer process crashes or is reclaimed under memory pressure. */
  onRenderProcessGone?: (details: { didCrash: boolean }) => void;
};

/**
 * Returns the Android-only `WebView` props for the remote screen viewer.
 * Returns an empty object on non-Android platforms so callers can spread it unconditionally.
 */
export function remoteScreenAndroidWebViewProps(
  options: RemoteScreenAndroidWebViewOptions = {},
  os: string = Platform.OS,
): Partial<WebViewProps> {
  if (os !== 'android') return {};

  const props: Partial<WebViewProps> = {
    // Lock out Android WebView's own pinch/double-tap zoom controls; the viewer page handles zoom.
    setBuiltInZoomControls: false,
    setDisplayZoomControls: false,
    // Keep page CSS pixels independent of Android Accessibility font scaling.
    textZoom: 100,
    // Suppress Android 12+ edge stretch / overscroll glow when dragging near screen edges.
    overScrollMode: 'never',
    nestedScrollEnabled: false,
    showsHorizontalScrollIndicator: false,
    showsVerticalScrollIndicator: false,
    // Prevent `<video class="stripe">` elements from opening Android's fullscreen media player.
    allowsFullscreenVideo: false,
    // Keep Activity hardware acceleration without forcing a redundant software/offscreen layer.
    androidLayerType: 'none',
    // Keep file/autofill/mixed-content surfaces locked down.
    allowFileAccess: false,
    allowFileAccessFromFileURLs: false,
    allowUniversalAccessFromFileURLs: false,
    saveFormDataDisabled: true,
    thirdPartyCookiesEnabled: false,
    mixedContentMode: 'never',
    domStorageEnabled: true,
    javaScriptEnabled: true,
  };

  if (options.onRenderProcessGone !== undefined) {
    const handler = options.onRenderProcessGone;
    props.onRenderProcessGone = (event) => {
      handler({ didCrash: Boolean(event.nativeEvent.didCrash) });
    };
  }

  return props;
}
