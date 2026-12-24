/**
 * The larger diagram over the chat: a full-screen "Diagram" sheet like the table preview (`TablePreview.tsx`), with the
 * finished drawing fitted to it, pinched and dragged like any page. Desktop's twin is `mermaid_diagram_modal.rs`.
 */

import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { useFoldSheetTop } from '../../../components/common/foldAvoidance';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { DiagramCopy } from '../../../copy/diagrams';
import { useHoldAutoReload } from '../../../updates/reloadRestore';
import { diagramViewPage } from '../diagrams/page';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { useChatOverlayStore } from './overlayStore';

export function DiagramPreview() {
  const preview = useChatOverlayStore((state) => state.diagramPreview);
  useHoldAutoReload(preview !== null, 'diagram-preview');
  return preview === null ? null : <Sheet svg={preview.svg} source={preview.source} />;
}

function Sheet({ svg, source }: { svg: string; source: string }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const safe = useModalSafeArea();
  const foldTop = useFoldSheetTop();
  const [copied, setCopied] = useState(false);
  const page = useMemo(() => ({ html: diagramViewPage(svg, P.background) }), [P.background, svg]);
  const close = () => useChatOverlayStore.setState({ diagramPreview: null });
  return (
    <Modal visible transparent animationType='fade' onRequestClose={close} statusBarTranslucent>
      <View
        style={[
          styles.backdrop,
          { paddingTop: foldTop ?? safe.frame.paddingTop + 12, paddingBottom: safe.bottom + 12 },
        ]}
      >
        <View style={[styles.card, safe.sideMargins]}>
          <View style={styles.header}>
            <Text style={styles.title}>{DiagramCopy.title}</Text>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={DiagramCopy.copyText}
                hitSlop={6}
                onPress={() => void Clipboard.setStringAsync(source).then(() => setCopied(true))}
                style={styles.action}
              >
                <Glyph name={copied ? 'check' : 'copy'} size={16} color={P.muted} />
              </Pressable>
              <Pressable
                accessibilityRole='button'
                accessibilityLabel={DiagramCopy.close}
                hitSlop={8}
                onPress={close}
                style={styles.action}
              >
                <Glyph name='x' size={16} color={P.muted} />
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
  backdrop: { flex: 1, paddingHorizontal: 12, backgroundColor: P.modalBackdrop },
  card: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: P.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 12,
    paddingVertical: 12,
  },
  title: { color: P.foreground, fontSize: 18, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  page: { flex: 1, backgroundColor: P.background },
}));
