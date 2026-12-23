/**
 * Android parity helpers for RemoteScreenScreen (Back handling, microphone permissions,
 * and Android WebView container props).
 */

export {
  DOUBLE_BACK_EXIT_WINDOW_MS,
  useRemoteScreenAndroidBack,
  type UseRemoteScreenAndroidBackOptions,
} from './backHandler';

export {
  checkRemoteScreenMicPermission,
  openRemoteScreenPermissionSettings,
  requestRemoteScreenMicPermission,
  type RemoteScreenPermissionResult,
  type RemoteScreenPermissionStatus,
} from './permissions';

export {
  remoteScreenAndroidWebViewProps,
  type RemoteScreenAndroidWebViewOptions,
} from './webViewConfig';
