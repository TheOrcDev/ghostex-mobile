/**
 * Lower-half viewer deck, chrome rails/bars, keyboard strips, legacy top bar, and toast rendering
 * for `RemoteScreenScreen`. Exported as a pure render helper so `RemoteScreenScreen` keeps a flat
 * element tree.
 */

import { useMemo } from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import NoticeToast from '../../components/common/NoticeToast';
import { RemoteScreenCopy } from '../../copy';
import { t } from '../../i18n';
import { HeldKeysRibbon, KeyboardAccessory, SpecialKeysDeck } from '../keyboard';
import { MicLandscapeRail } from '../mic';
import { StaleFrameDeck, WeakLinkSuggestionRow } from '../StaleFrameDeck';
import TrackpadDeck from '../TrackpadDeck';
import { DeckButton, DeckCard, REMOTE_SCREEN_LAYOUT, viewerFg74 } from '../ui';
import ViewerChrome from '../ViewerChrome';
import { VoiceAgentDock } from '../voice';
import type { ViewerRenderContext } from './types';
import { viewerStyles as styles } from './viewerStyles';

export function renderViewerDeck(ctx: ViewerRenderContext) {
  const {
    core,
    session,
    sourceSwitch: src,
    bridge,
    control,
    appearance,
    layout,
    desktopAspect,
    showV2Chrome,
    openingPhase,
    isOpeningOrFailed,
    isWaitingScreenAccess,
    isStaleLive,
    cannotControl,
    selectedDisplayLabel,
    activeTab,
    showHints,
    showFreefallStrip,
    showLandscapeMicRail,
    headerStatusOverride,
    transfersActive,
    card,
    mic,
    voiceDock,
    keyController,
    keySnapshot,
    keyboardDockHeight,
    renderMicTab,
    freefallStripNode,
    deckRibbonNode,
    copyFixSteps,
  } = ctx;

  const {
    state,
    name,
    locked,
    saveData,
    saveDataReopening,
    pageDisconnected,
    zoomScale,
    soundOn,
    soundOffered,
    currentScope,
    displays,
    mode,
    dragHeld,
    voiceOpen,
    keyboardSurface,
    keyboardOpen,
    copied,
    hostDetails,
    connectionHealth,
    releaseNoticeState,
  } = core;

  return (
    <>
      {showV2Chrome ? (
        <>
          {openingPhase === 'failed' ? (
            <View
              testID="viewer-opening-failed-deck"
              style={
                layout.isLandscape
                  ? [styles.failedLandscapePanel, { right: layout.panelRight }]
                  : [
                      styles.staleDeckWrap,
                      {
                        top: layout.deckTop,
                        bottom: layout.deckBottom,
                        left: layout.leftInset + 12,
                        right: layout.rightInset + 12,
                      },
                    ]
              }
            >
              <DeckCard style={styles.failedCard}>
                <Text style={[styles.failedTitle, { color: appearance.foreground }]}>
                  <Masked text={card.title} />
                </Text>
                {card.body !== '' ? (
                  <Text style={[styles.failedBody, { color: viewerFg74(appearance) }]}>
                    <Masked text={card.body} />
                  </Text>
                ) : null}
                <View style={styles.failedActions}>
                  {card.fixSteps !== '' ? (
                    <DeckButton
                      testID="viewer-failed-copy-steps"
                      label={copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyReport}
                      variant="neutral"
                      onPress={() => copyFixSteps(card.fixSteps)}
                    />
                  ) : null}
                  {card.retry ? (
                    <DeckButton
                      testID="viewer-failed-try-again"
                      label={card.retryLabel ?? RemoteScreenCopy.tryAgain}
                      variant="neutral"
                      onPress={() => {
                        core.setOpeningTimedOut(false);
                        core.setAttempt((n) => n + 1);
                      }}
                    />
                  ) : null}
                </View>
              </DeckCard>
            </View>
          ) : isWaitingScreenAccess && state.kind === 'ready' && state.problem !== null ? (
            <View
              testID="viewer-waiting-screen-access-deck"
              style={
                layout.isLandscape
                  ? [styles.failedLandscapePanel, { right: layout.panelRight }]
                  : [
                      styles.staleDeckWrap,
                      {
                        top: layout.deckTop,
                        bottom: layout.deckBottom,
                        left: layout.leftInset + 12,
                        right: layout.rightInset + 12,
                      },
                    ]
              }
            >
              <DeckCard style={styles.failedCard}>
                <Text style={[styles.failedTitle, { color: appearance.foreground }]}>{t(state.problem.title)}</Text>
                {state.problem.steps !== '' ? (
                  <Text style={[styles.failedBody, { color: viewerFg74(appearance) }]}>{t(state.problem.steps)}</Text>
                ) : null}
                {state.problem.fixSteps !== '' ? (
                  <View style={styles.failedActions}>
                    <DeckButton
                      testID="viewer-waiting-copy-steps"
                      label={copied ? RemoteScreenCopy.copied : RemoteScreenCopy.copyFixSteps}
                      variant="neutral"
                      onPress={() => copyFixSteps(state.problem?.fixSteps ?? '')}
                    />
                  </View>
                ) : null}
              </DeckCard>
            </View>
          ) : openingPhase === 'opening' && !layout.isLandscape ? (
            <View style={styles.openingDeckDim} pointerEvents="none">
              <TrackpadDeck
                layout={layout}
                dragHeld={false}
                showHint
                disabled
                onRightClick={control.handleRightClick}
                onToggleDrag={control.handleToggleDrag}
                onScrollStripRect={control.handleScrollStripRect}
              />
            </View>
          ) : isStaleLive ? (
            <View
              style={[
                styles.staleDeckWrap,
                layout.isLandscape
                  ? {
                      right: layout.panelRight,
                      top: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.topInset,
                      bottom: REMOTE_SCREEN_LAYOUT.panelVerticalMargin + layout.bottomInset,
                      width: REMOTE_SCREEN_LAYOUT.panelWidth,
                    }
                  : {
                      top: layout.deckTop,
                      bottom: layout.deckBottom,
                      left: layout.leftInset + 12,
                      right: layout.rightInset + 12,
                    },
              ]}
            >
              <StaleFrameDeck
                cellularActive={saveData}
                landscape={layout.isLandscape}
                onUseSmallerPicture={() => core.setSaveData(true)}
              />
            </View>
          ) : !layout.isLandscape && voiceOpen && !cannotControl && !keyboardOpen ? (
            <VoiceAgentDock
              dock={voiceDock}
              computerName={name}
              landscape={false}
              positioned
              style={{ top: layout.deckTop, bottom: layout.deckBottom }}
              heldKeysRibbon={
                keySnapshot.stillHeld.length > 0 ? (
                  <HeldKeysRibbon
                    chips={keySnapshot.stillHeld}
                    variant="deck"
                    onReleaseModifier={(mod) => keyController.releaseModifier(mod)}
                    onReleaseAll={() => keyController.releaseAll('user')}
                  />
                ) : undefined
              }
              renderMicTab={renderMicTab}
            />
          ) : !layout.isLandscape && mode === 'trackpad' && !cannotControl && !keyboardOpen ? (
            <TrackpadDeck
              layout={layout}
              dragHeld={dragHeld}
              showHint={showHints}
              disabled={pageDisconnected || src.sourceSwitch !== null || locked || saveDataReopening}
              heldKeysRibbon={deckRibbonNode}
              weakLinkOffer={
                !locked && connectionHealth.suggestCellular && !saveData ? (
                  <WeakLinkSuggestionRow
                    health={connectionHealth}
                    cellularActive={saveData}
                    onUseSmallerPicture={() => core.setSaveData(true)}
                  />
                ) : undefined
              }
              onRightClick={control.handleRightClick}
              onToggleDrag={control.handleToggleDrag}
              onScrollStripRect={control.handleScrollStripRect}
            />
          ) : null}

          {!layout.isLandscape &&
          mode === 'touch' &&
          !voiceOpen &&
          !cannotControl &&
          !isStaleLive &&
          !keyboardOpen &&
          (keySnapshot.stillHeld.length > 0 || showFreefallStrip) ? (
            <View
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                left: layout.leftInset + 12,
                right: layout.rightInset + 12,
                bottom: layout.deckBottom + 4,
                gap: 6,
                zIndex: 18,
              }}
            >
              {keySnapshot.stillHeld.length > 0 ? (
                <HeldKeysRibbon
                  chips={keySnapshot.stillHeld}
                  variant="touch"
                  onReleaseModifier={(mod) => keyController.releaseModifier(mod)}
                  onReleaseAll={() => keyController.releaseAll('user')}
                />
              ) : null}
              {freefallStripNode}
            </View>
          ) : null}

          {layout.isLandscape && voiceOpen && !cannotControl && !isStaleLive && !keyboardOpen ? (
            <VoiceAgentDock dock={voiceDock} computerName={name} landscape renderMicTab={renderMicTab} />
          ) : null}

          <ViewerChrome
            layout={layout}
            computerName={name}
            pillTitleOverride={
              currentScope === 'window' && src.activeWindowTitle.length > 0 ? src.activeWindowTitle : null
            }
            sourceLabel={saveDataReopening ? RemoteScreenCopy.opening : selectedDisplayLabel}
            canPickSource={!isOpeningOrFailed && !saveDataReopening}
            delayMs={saveDataReopening ? null : bridge.meanDelay}
            disconnected={pageDisconnected}
            zoomScale={zoomScale}
            cannotControl={cannotControl}
            // The computer's own notice says the same with its steps (ViewerStage).
            showCannotControlDeck={state.kind !== 'ready' || state.problem === null || core.problemHidden}
            soundOn={currentScope === 'window' ? false : soundOn}
            soundOffered={currentScope !== 'window' && soundOffered && (hostDetails?.soundEnabled ?? true)}
            mode={mode}
            activeTab={activeTab}
            dragHeld={dragHeld}
            releaseNotice={releaseNoticeState.value}
            showTouchHint={showHints && !voiceOpen}
            hideBottomBar={keyboardOpen && !cannotControl && !isStaleLive && !layout.isLandscape}
            hideLandscapeRails={keyboardOpen && !cannotControl && !isStaleLive}
            opening={isOpeningOrFailed}
            statusOverride={headerStatusOverride}
            voiceLive={
              mic.isTalking || mic.keptOn || voiceDock.voiceAgent.active || voiceDock.hasPendingFreefallConfirm
            }
            micTalking={mic.isTalking}
            transfersActive={transfersActive}
            connectionHealth={connectionHealth.updatedAtMs !== null ? connectionHealth : undefined}
            landscapeExtraLeftButton={
              !keyboardOpen && keySnapshot.stillHeld.length > 0 ? (
                <HeldKeysRibbon
                  chips={keySnapshot.stillHeld}
                  variant="rail"
                  onReleaseModifier={(mod) => keyController.releaseModifier(mod)}
                  onReleaseAll={() => keyController.releaseAll('user')}
                  style={{ marginBottom: 8 }}
                />
              ) : undefined
            }
            landscapeMicRail={showLandscapeMicRail ? <MicLandscapeRail mic={mic} /> : undefined}
            onClose={session.close}
            onOpenDisplays={src.openDisplaysAndWindowsPicker}
            onToggleSound={control.handleToggleSound}
            onFit={control.handleFit}
            onSelectTab={control.handleSelectTab}
            onRightClick={control.handleRightClick}
            onToggleDrag={control.handleToggleDrag}
          />

          <KeyboardAccessory
            visible={!isOpeningOrFailed && keyboardOpen && !cannotControl && !isStaleLive}
            mode={keyboardSurface === 'keys' ? 'keys' : 'system'}
            dockHeight={keyboardDockHeight}
            controller={keyController}
            snapshot={keySnapshot}
            desktopAspect={desktopAspect}
            disabled={pageDisconnected}
            onToggleKeysPage={() => {
              keyController.releaseFingerDownInputs();
              if (keyboardSurface === 'keys') {
                control.openSystemKeyboard();
              } else {
                // Set `keys` before dismissing the OS keyboard so `keyboardDidHide` leaves it open.
                core.setKeyboardSurface('keys');
                Keyboard.dismiss();
                bridge.sendCommand({ t: 'keyboard', open: false });
              }
            }}
            onHideKeyboard={control.dismissWebViewKeyboard}
          />

          <SpecialKeysDeck
            visible={!isOpeningOrFailed && keyboardSurface === 'keys' && !cannotControl && !isStaleLive}
            dockHeight={keyboardDockHeight}
            controller={keyController}
            snapshot={keySnapshot}
            desktopAspect={desktopAspect}
            disabled={pageDisconnected}
          />
        </>
      ) : (
        <View
          style={[
            styles.legacyTopBar,
            { top: layout.topInset + 8, left: layout.leftInset + 12, right: layout.rightInset + 12 },
          ]}
          pointerEvents="box-none"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={RemoteScreenCopy.close}
            onPress={session.close}
            hitSlop={10}
            style={styles.legacyPill}
          >
            <Text style={styles.legacyPillText}>{RemoteScreenCopy.close}</Text>
          </Pressable>
          {state.kind === 'ready' && displays.available.length >= 2 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenCopy.displays}
              onPress={src.openDisplaysAndWindowsPicker}
              hitSlop={10}
              style={styles.legacyPill}
            >
              <Text style={styles.legacyPillText}>{RemoteScreenCopy.displays}</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </>
  );
}

/** The short notice at the bottom. Drawn beside the deck, so a card over the deck does not hide it. */
export function renderViewerToast({ core, layout, showV2Chrome }: ViewerRenderContext) {
  const { inputRefusedState, backAgainHintState, toastState } = core;
  return (
    <ViewerNotice
      text={
        inputRefusedState.value ??
        (backAgainHintState.value !== null ? RemoteScreenCopy.pressBackAgainToClose : toastState.value)
      }
      bottom={showV2Chrome && !layout.isLandscape ? layout.deckBottom + 12 : layout.bottomInset + 16}
    />
  );
}

/** The shared toast for as long as the viewer has something to say (`useTimedNotice` times it). */
function ViewerNotice({ text, bottom }: { text: string | null; bottom: number }) {
  const notice = useMemo(() => (text === null ? null : { id: 0, message: text, error: false, lasting: true, kind: 'info' as const }), [text]);
  return <NoticeToast notice={notice} bottom={bottom} />;
}
