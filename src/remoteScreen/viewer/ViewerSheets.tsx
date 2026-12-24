/**
 * All modal sheets, pickers, confirmation dialogs, and security overlays mounted inside
 * `RemoteScreenScreen`. Exported as a pure render helper so `RemoteScreenScreen` keeps a flat
 * element tree.
 */

import { RemoteScreenCopy } from '../../copy';
import ActionsSheet, { ScreenshotSheet } from '../ActionsSheet';
import { releaseSecondsFrom, suggestsKeepScreenUnlocked } from '../awayModel';
import ClipboardSheet from '../ClipboardSheet';
import ControlsDrawer from '../ControlsDrawer';
import FilesSheet from '../FilesSheet';
import GestureGuide from '../GestureGuide';
import { ShortcutConfirmModal } from '../keyboard';
import { MicShortcutsSheet } from '../mic';
import ScopeUpgradeSheet from '../ScopeUpgradeSheet';
import { EndSessionSheet, ReconnectOverlay, SessionGuard } from '../security';
import { RemoteScreenSecurityCopy } from '../securityCopy';
import SettingsSheet from '../SettingsSheet';
import { ViewerDialog } from '../ui';
import WindowPickerSheet from '../WindowPickerSheet';
import type { ViewerRenderContext } from './types';

export function renderViewerSheets(ctx: ViewerRenderContext) {
  const {
    core,
    session,
    sourceSwitch: src,
    bridge,
    control,
    showV2Chrome,
    cannotControl,
    transfersActive,
    effectiveLiveFps,
    frontWindow,
    securityOverlayMode,
    micShortcuts,
    saveMicShortcuts,
    keyController,
    keySnapshot,
    clipboardBridge,
    onBackground,
    onForeground,
  } = ctx;

  const {
    state,
    machineId,
    machine,
    name,
    hostOs,
    mode,
    activeSheet,
    setActiveSheet,
    locked,
    filesOffered,
    filesCapabilities,
    remoteClipboard,
    hostDetails,
    qualityError,
    saveData,
    pointerSpeed,
    hostSupportsSlowPointer,
    followPointerWhenZoomed,
    reverseMouseScroll,
    reverseTrackpadScroll,
    lockOnEnd,
    hostLockOnEnd,
    displays,
    currentScope,
    activeWindowId,
  } = core;

  return (
    <>
      {showV2Chrome ? (
        <>
          <ShortcutConfirmModal
            visible={keySnapshot.pendingConfirm !== null}
            spec={keySnapshot.pendingConfirm?.spec ?? null}
            target={{
              computerName: name,
              appName: frontWindow.appName || undefined,
              windowTitle: frontWindow.windowTitle || undefined,
            }}
            onConfirm={() => keyController.confirmPendingShortcut()}
            onCancel={() => keyController.cancelPendingShortcut()}
          />

          <GestureGuide
            visible={activeSheet === 'gestureGuide'}
            currentMode={mode}
            onDismiss={core.dismissActiveSheet}
          />

          <ControlsDrawer
            visible={activeSheet === 'controls'}
            hostOs={hostOs}
            cannotControl={cannotControl}
            filesOffered={filesOffered}
            transfersActive={transfersActive}
            onClose={() => setActiveSheet('none')}
            onSendKeys={control.handleSendKeys}
            onOpenScreenshot={() => setActiveSheet('screenshot')}
            onOpenFiles={() => setActiveSheet('files')}
            onOpenClipboard={() => setActiveSheet('clipboard')}
            onOpenActions={() => {
              src.refreshWindowNames();
              setActiveSheet('actions');
            }}
            onOpenSettings={() => {
              core.setQualityError(null);
              setActiveSheet('settings');
            }}
            onOpenGestures={() => setActiveSheet('gestureGuide')}
          />

          <ActionsSheet
            visible={activeSheet === 'actions'}
            covered={keySnapshot.pendingConfirm !== null}
            computerName={name}
            hostOs={hostOs}
            frontAppName={frontWindow.appName}
            canLockComputer={hostOs === 'macos' || hostOs === ''}
            onBack={() => setActiveSheet('controls')}
            onClose={() => setActiveSheet('none')}
            onSendKeys={control.handleSendKeys}
            onRequestAction={control.handleRequestDangerousAction}
          />

          <ScreenshotSheet
            visible={activeSheet === 'screenshot'}
            viewerUri={state.kind === 'ready' ? state.uri : ''}
            onClose={() => setActiveSheet('none')}
          />

          <FilesSheet
            visible={activeSheet === 'files'}
            onClose={() => setActiveSheet('none')}
            viewerUri={state.kind === 'ready' ? state.uri : ''}
            computerName={name}
            capabilities={filesCapabilities}
            onSubLayerChange={core.setFilesSubLayerOpen}
          />

          <ClipboardSheet
            visible={activeSheet === 'clipboard'}
            onClose={() => setActiveSheet('none')}
            onBack={() => setActiveSheet('controls')}
            computerName={name}
            remoteOs={hostOs}
            clipboardEnabled={hostDetails?.clipboardEnabled === true}
            locked={locked}
            cannotControl={cannotControl}
            computerClipboard={remoteClipboard}
            bridge={clipboardBridge}
            onOpenFiles={filesOffered ? () => setActiveSheet('files') : undefined}
          />

          <SettingsSheet
            visible={activeSheet === 'settings'}
            computerName={name}
            quality={hostDetails?.quality ?? 'balanced'}
            liveFps={effectiveLiveFps}
            delayMs={bridge.meanDelay}
            qualityError={qualityError}
            saveData={saveData}
            pointerSpeed={pointerSpeed}
            minPointerSpeed={hostSupportsSlowPointer ? 0.5 : 1.0}
            followPointerWhenZoomed={followPointerWhenZoomed}
            reverseMouseScroll={reverseMouseScroll}
            reverseTrackpadScroll={reverseTrackpadScroll}
            lockOnEnd={lockOnEnd}
            hostLockOnEnd={hostLockOnEnd}
            hostDetails={hostDetails}
            onChangeQuality={control.handleChangeQuality}
            onChangeSaveData={core.setSaveData}
            onChangePointerSpeed={core.setPointerSpeed}
            onChangeFollowPointer={core.setFollowPointerWhenZoomed}
            onChangeReverseMouse={core.setReverseMouseScroll}
            onChangeReverseTrackpad={core.setReverseTrackpadScroll}
            onChangeLockOnEnd={(on) => core.setLockOnEnd(machineId, on)}
            onBack={() => setActiveSheet('controls')}
            onClose={() => setActiveSheet('none')}
          />

          <MicShortcutsSheet
            visible={activeSheet === 'micShortcuts'}
            computerName={name || RemoteScreenCopy.computerFallbackTitle}
            computerPlatform={hostOs || undefined}
            supportsFnKey={core.hostSupportsFnKey}
            shortcuts={micShortcuts}
            onSave={saveMicShortcuts}
            onClose={() => setActiveSheet('none')}
          />
        </>
      ) : null}

      <WindowPickerSheet
        visible={activeSheet === 'displays'}
        onClose={() => setActiveSheet('none')}
        machine={machine}
        displays={displays}
        windows={src.pickerWindows}
        loading={src.pickerLoading}
        windowsError={src.pickerWindowsError}
        onRetryWindows={src.openDisplaysAndWindowsPicker}
        displaysOnly={core.bridgeMode === 'legacy'}
        currentScope={currentScope}
        activeWindowId={activeWindowId}
        activeDisplayId={displays.selected}
        onSelectWindow={src.handleSelectWindowFromPicker}
        onSelectDisplay={src.handleSelectDisplayFromPicker}
      />

      <ScopeUpgradeSheet
        visible={src.pendingScopeUpgrade !== null}
        currentWindowLabel={src.activeWindowTitle}
        targetDisplayLabel={src.pendingScopeUpgrade?.label ?? ''}
        computerName={name}
        onConfirm={() => {
          if (src.pendingScopeUpgrade !== null) {
            src.commitDisplaySwitch(src.pendingScopeUpgrade.display, src.pendingScopeUpgrade.label);
          }
        }}
        onCancel={() => src.setPendingScopeUpgrade(null)}
      />

      <ReconnectOverlay
        mode={securityOverlayMode}
        computerName={name}
        layout={ctx.layout}
        releaseSeconds={releaseSecondsFrom(core.hostInputReleaseAfterMs)}
        suggestKeepScreenUnlocked={suggestsKeepScreenUnlocked({
          keepsScreenUnlocked: core.hostKeepsScreenUnlocked,
          watch: core.lockWatch,
        })}
        idleTimeoutSecs={session.readySession?.idleTimeoutSecs ?? null}
        asksAgainNextTime={ctx.asksAgainNextTime}
        stopProblem={ctx.stopProblem}
        reportCopied={core.copied}
        onCopyReport={ctx.copyFixSteps}
        onRetry={() => {
          session.resetForRetry();
          core.setAttempt((n) => n + 1);
        }}
        onClose={session.close}
      />

      <SessionGuard
        enabled={state.kind === 'ready' && session.stoppedReason === null}
        computerName={name}
        onCover={() => control.releaseAllInputs(false)}
        onBackground={onBackground}
        onForeground={onForeground}
      />

      <ViewerDialog
        testID="remote-screen-locking-dialog"
        visible={session.closingLockPending}
        onDismiss={session.exitWithoutWaitingForLock}
        icon="lock"
        title={RemoteScreenSecurityCopy.lockingComputerTitle(name || RemoteScreenCopy.computerFallbackTitle)}
        message={RemoteScreenSecurityCopy.lockingComputerBody}
        actions={[
          {
            label: RemoteScreenSecurityCopy.closeWithoutWaiting,
            kind: 'neutral',
            onPress: session.exitWithoutWaitingForLock,
          },
        ]}
      />

      <EndSessionSheet
        visible={!session.closingLockPending && session.lockReceipt !== 'not_requested'}
        computerName={name}
        lockReceipt={session.lockReceipt}
        retryingLock={session.retryingLock}
        onRetryLock={session.handleRetryLock}
        onDone={() => {
          session.setLockReceipt('not_requested');
          core.goBack();
        }}
      />
    </>
  );
}
