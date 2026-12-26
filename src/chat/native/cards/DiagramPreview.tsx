/**
 * The larger diagram over the chat: a "Diagram" sheet with the finished drawing fitted to it, pinched and dragged like
 * any page. Desktop's twin is `mermaid_diagram_modal.rs`.
 *
 * CDXC:SessionChat 2026-12-24 DECISION: User picked "Large diagram fills the screen": the sheet runs from side to side
 * and down to the bottom edge, with no strip of the chat around it.
 */

import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import Modal from '../../../components/common/AppModal';
import { useFoldSheetTop } from '../../../components/common/foldAvoidance';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { DiagramCopy } from '../../../copy/diagrams';
import { useHoldAutoReload } from '../../../updates/reloadRestore';
import { diagramViewPage } from '../diagrams/page';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { useChatOverlayStore, type DiagramPreviewSource } from './overlayStore';

export function DiagramPreview() {
  const preview = useChatOverlayStore((state) => state.diagramPreview);
  return (
    <DiagramPreviewModal preview={preview} onClose={() => useChatOverlayStore.setState({ diagramPreview: null })} />
  );
}

/** The same preview for a diagram no chat draws over (`MarkdownBox`). */
export function DiagramPreviewModal({
  preview,
  onClose,
}: {
  preview: DiagramPreviewSource | null;
  onClose: () => void;
}) {
  useHoldAutoReload(preview !== null, 'diagram-preview');
  return preview === null ? null : <Sheet svg={preview.svg} source={preview.source} close={onClose} />;
}

function Sheet({ svg, source, close }: DiagramPreviewSource & { close: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const safe = useModalSafeArea();
  const foldTop = useFoldSheetTop();
  const [copied, setCopied] = useState(false);
  const page = useMemo(() => ({ html: diagramViewPage(svg, P.background) }), [P.background, svg]);
  return (
    <Modal visible transparent animationType='fade' onRequestClose={close} statusBarTranslucent>
      <View
        style={[
          styles.backdrop,
          { paddingTop: foldTop ?? safe.frame.paddingTop + 12 },
        ]}
      >
        <View style={styles.card}>
          <View style={[styles.header, safe.sideMargins]}>
            <Text style={styles.title}>{DiagramCopy.title}</Text>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={DiagramCopy.copyText}
                onPress={() => void Clipboard.setStringAsync(source).then(() => setCopied(true))}
                style={styles.action}
              >
                <Glyph name={copied ? 'check' : 'copy'} size={18} color={P.muted} />
              </Pressable>
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={DiagramCopy.close}
                onPress={close}
                style={styles.action}
              >
                <Glyph name='x' size={20} color={P.muted} />
              </Pressable>
            </View>
          </View>
          <WebView<object>
            source={page}
            originWhitelist={['about:blank']}
            javaScriptEnabled={false}
            setBuiltInZoomControls
            setDisplayZoomControls={false}
            style={styles.page}
          />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((P) => ({
  backdrop: { flex: 1, backgroundColor: P.modalBackdrop },
  card: {
    flex: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderColor: P.border,
    backgroundColor: P.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 56,
    paddingLeft: 18,
    paddingRight: 6,
  },
  title: { color: P.foreground, fontSize: 18, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1, backgroundColor: P.background },
}));
