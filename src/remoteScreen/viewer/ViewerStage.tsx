/**
 * Picture stage rendering for `RemoteScreenScreen`: the viewer `<WebView>`, opening/failed picture
 * surface, `SourceSwitchOverlay`, Save-data reopening cover, and partial-problem notice card.
 *
 * Exported as a pure render helper so `RemoteScreenScreen` keeps a flat element tree.
 */

import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { RemoteScreenCopy } from '../../copy';
import { t } from '../../i18n';
import SourceSwitchOverlay from '../SourceSwitchOverlay';
import { RemoteScreenIcon, viewerFg55, viewerFg74 } from '../ui';
import type { ViewerRenderContext } from './types';
import { viewerStyles as styles } from './viewerStyles';

export function renderViewerStage(ctx: ViewerRenderContext) {
  const {
    core,
    sourceSwitch: src,
    bridge,
    appearance,
    layout,
    activePictureFrame,
    showV2Chrome,
    openingPhase,
    isOpeningOrFailed,
    isWaitingScreenAccess,
    isStaleLive,
    mic,
    copyFixSteps,
  } = ctx;
  const { state, name, locked, problemHidden, copied, saveDataReopening, webViewReloadKey, webViewRef } = core;
  const cardStyle = [styles.card, { backgroundColor: appearance.card, borderColor: appearance.border }];

  return (
    <>
      {state.kind === 'ready' ? (
        <View
          style={[styles.webview, isStaleLive ? styles.webviewStale : null]}
          pointerEvents={
            isOpeningOrFailed || isStaleLive || src.sourceSwitch !== null || saveDataReopening ? 'none' : 'auto'
          }
        >
          <WebView<object>
            key={`${bridge.viewerUri}:${webViewReloadKey}`}
            ref={webViewRef}
            source={{ uri: bridge.viewerUri }}
            style={styles.webview}
            originWhitelist={['http://*']}
            onShouldStartLoadWithRequest={bridge.shouldStartLoad}
            onMessage={bridge.handleWebViewMessage}
            onLoadEnd={() => {
              mic.onWebViewLoadEnd();
              bridge.handleWebViewLoadEnd();
            }}
            onContentProcessDidTerminate={bridge.handleWebViewProcessCrash}
            {...mic.webViewProps}
            keyboardDisplayRequiresUserAction={false}
            hideKeyboardAccessoryView
            allowsBackForwardNavigationGestures={false}
            // `dataDetectorTypes` is iOS-only; passing a string on Android Fabric triggers a native
            // SIGABRT inside `RNCWebViewDataDetectorTypesMaskWrapped` (expects an array or undefined).
            {...(Platform.OS === 'ios' ? { dataDetectorTypes: 'none' as const } : {})}
            bounces={false}
            scrollEnabled={false}
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            {...bridge.androidWebViewProps}
            onError={bridge.handleWebViewError}
            onHttpError={bridge.handleWebViewHttpError}
            webviewDebuggingEnabled={__DEV__}
          />
        </View>
      ) : null}

      {showV2Chrome && isOpeningOrFailed && src.sourceSwitch === null ? (
        <View
          testID={openingPhase === 'opening' ? 'viewer-opening-picture' : 'viewer-failed-picture'}
          style={[
            styles.openingPictureLayer,
            {
              left: activePictureFrame.x,
              top: activePictureFrame.y,
              width: activePictureFrame.w,
              height: activePictureFrame.h,
            },
          ]}
        >
          {openingPhase === 'opening' ? (
            <>
              <ActivityIndicator size="large" color={appearance.foreground} />
              <Text style={[styles.openingPictureText, { color: viewerFg74(appearance) }]}>
                {isWaitingScreenAccess && state.kind === 'ready' && state.problem !== null
                  ? state.problem.title
                  : RemoteScreenCopy.starting(name)}
              </Text>
            </>
          ) : (
            <RemoteScreenIcon name="browser-x" size={38} color={viewerFg55(appearance)} strokeWidth={1.5} />
          )}
        </View>
      ) : null}

      {state.kind === 'ready' && src.sourceSwitch !== null ? (
        <View
          style={[
            styles.sourceSwitchLayer,
            {
              left: activePictureFrame.x,
              top: activePictureFrame.y,
              width: activePictureFrame.w,
              height: activePictureFrame.h,
            },
          ]}
        >
          {src.sourceSwitch.kind === 'opening' ? (
            <SourceSwitchOverlay
              kind="opening"
              label={src.sourceSwitch.label}
              timedOut={src.sourceSwitch.timedOut}
              failed={src.sourceSwitch.failed}
              height={activePictureFrame.h}
              onGoBack={src.goBackFromSourceSwitch}
            />
          ) : src.sourceSwitch.kind === 'protected' ? (
            <SourceSwitchOverlay
              kind="protected"
              height={activePictureFrame.h}
              onPickAnother={src.openDisplaysAndWindowsPicker}
            />
          ) : (
            <SourceSwitchOverlay
              kind={src.sourceSwitch.kind}
              height={activePictureFrame.h}
              onPickAnother={src.openDisplaysAndWindowsPicker}
            />
          )}
        </View>
      ) : null}

      {state.kind === 'ready' && src.sourceSwitch === null && saveDataReopening ? (
        <View
          testID="save-data-opening-overlay"
          style={[
            styles.sourceSwitchLayer,
            styles.openingOverlay,
            {
              left: activePictureFrame.x,
              top: activePictureFrame.y,
              width: activePictureFrame.w,
              height: activePictureFrame.h,
            },
          ]}
        >
          <ActivityIndicator size="small" color={appearance.foreground} />
          <Text style={[styles.openingOverlayText, { color: viewerFg74(appearance) }]}>
            {RemoteScreenCopy.starting(name)}
          </Text>
        </View>
      ) : null}

      {state.kind === 'ready' && state.problem !== null && !problemHidden && !locked && !isWaitingScreenAccess ? (
        <View
          style={[
            styles.problemLayer,
            { bottom: showV2Chrome && !layout.isLandscape ? layout.deckBottom + 12 : layout.bottomInset + 16 },
          ]}
          pointerEvents="box-none"
        >
          <View style={cardStyle}>
            <Text style={[styles.cardTitle, { color: appearance.foreground }]}>{t(state.problem.title)}</Text>
            {state.problem.steps !== '' ? (
              <Text style={[styles.cardBody, { color: appearance.muted }]}>{t(state.problem.steps)}</Text>
            ) : null}
            <View style={styles.problemButtons}>
              {state.problem.fixSteps !== '' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => copyFixSteps(state.problem?.fixSteps ?? '')}
                  style={({ pressed }) => [
                    styles.button,
                    { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                  ]}
                >
                  <Text style={[styles.buttonText, { color: appearance.foreground }]}>
                    {copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyFixSteps}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => core.setProblemHidden(true)}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
                ]}
              >
                <Text style={[styles.buttonText, { color: appearance.foreground }]}>{RemoteScreenCopy.hide}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </>
  );
}
