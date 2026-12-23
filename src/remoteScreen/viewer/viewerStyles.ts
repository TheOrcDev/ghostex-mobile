/**
 * Shared styles for `RemoteScreenScreen`, `ViewerStage`, and `ViewerDeck`.
 */

import { StyleSheet } from 'react-native';

import { STALE_PICTURE_OPACITY } from '../StaleFrameDeck';
import { REMOTE_SCREEN_COLORS } from '../ui';

export const viewerStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: REMOTE_SCREEN_COLORS.page },
  behindSheets: { flex: 1 },
  webview: { flex: 1, backgroundColor: REMOTE_SCREEN_COLORS.page },
  webviewStale: { opacity: STALE_PICTURE_OPACITY },
  openingPictureLayer: {
    position: 'absolute',
    backgroundColor: '#0B0D10',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 24,
    zIndex: 15,
  },
  openingPictureText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  openingDeckDim: {
    ...StyleSheet.absoluteFill,
    opacity: 0.36,
    zIndex: 13,
  },
  failedLandscapePanel: {
    position: 'absolute',
    top: 12,
    bottom: 12,
    width: 328,
    zIndex: 22,
  },
  failedCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 20,
    gap: 10,
  },
  failedTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  failedBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 280,
  },
  failedActions: {
    width: '100%',
    maxWidth: 248,
    marginTop: 8,
    gap: 10,
  },
  staleDeckWrap: { position: 'absolute', zIndex: 14 },
  sourceSwitchLayer: { position: 'absolute', zIndex: 17, overflow: 'hidden' },
  openingOverlay: {
    backgroundColor: '#0B0D10',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  openingOverlayText: {
    fontSize: 13.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  ribbonStack: { gap: 6 },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  cardBody: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  button: { marginTop: 8, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8 },
  buttonText: { fontSize: 15, fontWeight: '600' },
  problemLayer: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 24, zIndex: 18 },
  problemButtons: { flexDirection: 'row', gap: 8 },
  legacyTopBar: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between', zIndex: 20 },
  legacyPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)' },
  legacyPillText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.78)',
    zIndex: 25,
  },
});
