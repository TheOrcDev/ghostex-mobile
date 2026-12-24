/**
 * Mark up: a picture in the chat box, drawn on before it is sent. Crop, arrows, boxes and text over the picture, with
 * Undo, Discard and Save, like the desktop's Capture editor opened from a chat picture. Drawn inside the image viewer's
 * own Modal (`cards/ImageViewer.tsx`): an iPhone cannot open a second one while the first is leaving. The drawing itself
 * is a page's (`page.ts`).
 *
 * CDXC:GhostexCapture 2026-12-24 DECISION:
 * User picked "Type right on the picture" for adding text on the phone: no text box at all, the words grow where they
 * will stay, with Cancel and Add on top and the colours above the keyboard. The field that takes the typing is therefore
 * on the screen but not seen; the page draws its words and its caret.
 */

import { File, Paths } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { showAlert } from '../../../components/common/dialog/alert';
import KeyboardAvoidingContainer from '../../../components/common/keyboard/KeyboardAvoidingContainer';
import { useModalSafeArea } from '../../../components/common/modalSafeArea';
import { MarkUpCopy } from '../../../copy/markUp';
import { Glyph, type GlyphName } from '../cards/icons';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { markUpPage, type MarkUpMessage, type MarkUpTool } from './page';

/** The desktop's `COLORS` (ghostex_capture/editor/model.rs). */
const COLORS = [
  { hex: '#ef4444', label: () => MarkUpCopy.red },
  { hex: '#facc15', label: () => MarkUpCopy.yellow },
  { hex: '#3b82f6', label: () => MarkUpCopy.blue },
  { hex: '#ffffff', label: () => MarkUpCopy.white },
];
const TOOLS: readonly { tool: MarkUpTool; icon: GlyphName; label: () => string }[] = [
  { tool: 'crop', icon: 'crop', label: () => MarkUpCopy.crop },
  { tool: 'arrow', icon: 'arrow-up-right', label: () => MarkUpCopy.arrow },
  { tool: 'box', icon: 'rectangle', label: () => MarkUpCopy.box },
  { tool: 'text', icon: 'text', label: () => MarkUpCopy.text },
];
/** A photo is several megabytes; it goes to the page in pieces of this many characters. */
const PIECE = 512 * 1024;

export type MarkedPicture = { uri: string; name: string };

/** The marked copy as a file in the app's cache, ready to upload in the picture's place. */
async function saveMarkedPicture(name: string, mediaType: string, base64: string): Promise<MarkedPicture> {
  const stem = name.replace(/\.[^.]*$/u, '').replace(/-marked-\d+$/u, '') || 'picture';
  const marked = `${stem}-marked-${Date.now()}.${mediaType === 'image/jpeg' ? 'jpg' : 'png'}`;
  const file = new File(Paths.cache, marked);
  file.create({ intermediates: true, overwrite: true });
  await file.write(base64, { encoding: 'base64' });
  return { uri: file.uri, name: marked };
}

export function PictureMarkup({
  uri,
  name,
  onSave,
  onClose,
}: {
  /** The picture's bytes, as a `data:` address. */
  uri: string;
  name: string;
  onSave: (marked: MarkedPicture) => void;
  /** Discard, or Save with nothing drawn: the picture stays as it was. */
  onClose: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const safe = useModalSafeArea();
  const webView = useRef<WebView<object>>(null);
  const input = useRef<TextInputInstance>(null);
  const page = useMemo(() => ({ html: markUpPage(P.background) }), [P.background]);
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [steps, setSteps] = useState(0);
  const [tool, setTool] = useState<MarkUpTool>('arrow');
  const [color, setColor] = useState(COLORS[0]!.hex);
  /** The words being typed for the Text tool; null while none are. */
  const [words, setWords] = useState<string | null>(null);
  const call = (script: string) => webView.current?.injectJavaScript(`window.gx.${script}; true;`);

  const unreadable = () => {
    onClose();
    showAlert(MarkUpCopy.openFailedTitle, MarkUpCopy.openFailed);
  };
  const notSaved = () => {
    setSaving(false);
    showAlert(MarkUpCopy.saveFailedTitle, MarkUpCopy.saveFailed);
  };

  const receive = (event: WebViewMessageEvent) => {
    let message: MarkUpMessage;
    try {
      message = JSON.parse(event.nativeEvent.data) as MarkUpMessage;
    } catch {
      return;
    }
    switch (message.type) {
      case 'ready': {
        const comma = uri.indexOf(',');
        const mediaType = /^data:([^;,]+)/u.exec(uri)?.[1] ?? 'image/png';
        for (let at = comma + 1; at < uri.length; at += PIECE)
          call(`part(${JSON.stringify(uri.slice(at, at + PIECE))})`);
        call(`open(${JSON.stringify(mediaType)})`);
        break;
      }
      case 'opened':
        setOpened(true);
        break;
      case 'unreadable':
        unreadable();
        break;
      case 'steps':
        setSteps(message.count);
        break;
      case 'typing':
        setWords((current) => current ?? '');
        // Android's Back puts the keyboard away and leaves the words: the next tap brings it again.
        input.current?.focus();
        break;
      case 'saved':
        saveMarkedPicture(name, message.mediaType, message.base64).then(onSave, notSaved);
        break;
      case 'notSaved':
        notSaved();
        break;
    }
  };

  const pickTool = (next: MarkUpTool) => {
    setTool(next);
    call(`tool(${JSON.stringify(next)})`);
  };
  const pickColor = (hex: string) => {
    setColor(hex);
    call(`color(${JSON.stringify(hex)})`);
  };
  const place = (keep: boolean) => {
    setWords(null);
    call(`place(${keep})`);
  };
  const save = () => {
    if (steps === 0) {
      onClose();
      return;
    }
    setSaving(true);
    call('save()');
  };
  // The page lives in its own process, which a phone short of memory may end: the picture itself is untouched.
  const stopped = () => {
    onClose();
    showAlert(MarkUpCopy.stoppedTitle, MarkUpCopy.stopped);
  };

  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(notSaved, 20_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving]);

  return (
    <KeyboardAvoidingContainer style={styles.screen}>
      <View style={[styles.header, { paddingTop: safe.frame.paddingTop + 8 }, safe.sideMargins]}>
        {words === null ? (
          <>
            <HeaderButton label={MarkUpCopy.discard} onPress={onClose} />
            <View style={styles.space} />
            <Pressable
              accessibilityRole='button'
              accessibilityLabel={MarkUpCopy.undo}
              accessibilityState={{ disabled: steps === 0 || saving }}
              disabled={steps === 0 || saving}
              onPress={() => call('undo()')}
              style={[styles.undo, (steps === 0 || saving) && styles.off]}
            >
              <Glyph name='arrow-back-up' size={20} color={P.foreground} />
            </Pressable>
            <HeaderButton main label={MarkUpCopy.save} disabled={!opened || saving} onPress={save} />
          </>
        ) : (
          <>
            <HeaderButton label={MarkUpCopy.cancelText} onPress={() => place(false)} />
            <Text style={styles.title} numberOfLines={1}>
              {MarkUpCopy.addTextTitle}
            </Text>
            <HeaderButton
              main
              label={MarkUpCopy.addText}
              disabled={words.trim().length === 0}
              onPress={() => place(true)}
            />
          </>
        )}
      </View>
      <View style={styles.stage}>
        <WebView<object>
          ref={webView}
          source={page}
          originWhitelist={['about:blank']}
          javaScriptEnabled
          scrollEnabled={false}
          bounces={false}
          overScrollMode='never'
          onMessage={receive}
          onRenderProcessGone={stopped}
          onContentProcessDidTerminate={stopped}
          style={styles.page}
        />
        {words !== null ? (
          <TextInput
            ref={input}
            autoFocus
            value={words}
            onChangeText={(next) => {
              setWords(next);
              call(`words(${JSON.stringify(next)})`);
            }}
            onSelectionChange={(event) => call(`caret(${event.nativeEvent.selection.end})`)}
            onSubmitEditing={() => place(true)}
            accessibilityLabel={MarkUpCopy.typeText}
            returnKeyType='done'
            caretHidden
            pointerEvents='none'
            style={styles.input}
          />
        ) : null}
        {!opened || saving ? (
          <View style={styles.wait} pointerEvents={saving ? 'auto' : 'none'}>
            <ActivityIndicator color={P.muted} />
          </View>
        ) : null}
      </View>
      <View
        style={[
          styles.tools,
          words !== null ? styles.typingTools : { paddingBottom: Math.max(12, safe.bottom) },
          safe.sideMargins,
        ]}
      >
        {words === null ? (
          <View style={styles.toolRow} accessibilityRole='radiogroup'>
            {TOOLS.map((entry) => (
              <Pressable
                key={entry.tool}
                accessibilityRole='radio'
                accessibilityLabel={entry.label()}
                accessibilityState={{ checked: tool === entry.tool }}
                onPress={() => pickTool(entry.tool)}
                style={[styles.tool, tool === entry.tool && { backgroundColor: P.pressed }]}
              >
                <Glyph
                  name={entry.icon}
                  size={20}
                  strokeWidth={1.8}
                  color={tool === entry.tool ? P.foreground : P.muted}
                />
                <Text style={[styles.toolLabel, tool === entry.tool && { color: P.foreground }]} numberOfLines={1}>
                  {entry.label()}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {tool === 'crop' ? null : (
          <View style={[styles.colors, words !== null && styles.typingColors]} accessibilityRole='radiogroup'>
            {COLORS.map((entry) => (
              <Pressable
                key={entry.hex}
                accessibilityRole='radio'
                accessibilityLabel={entry.label()}
                accessibilityState={{ checked: color === entry.hex }}
                onPress={() => pickColor(entry.hex)}
                style={[styles.color, words !== null && styles.typingColor]}
              >
                <View style={[styles.ring, color === entry.hex && { borderColor: P.foreground }]}>
                  <View style={[styles.dot, { backgroundColor: entry.hex }]} />
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </KeyboardAvoidingContainer>
  );
}

/** A button in Mark up's top bar; `main` is the one that keeps what was made. */
function HeaderButton({
  label,
  main = false,
  disabled = false,
  onPress,
}: {
  label: string;
  main?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole='button'
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        main
          ? { backgroundColor: pressed ? P.primaryFillPressed : P.primaryFill }
          : { backgroundColor: pressed ? P.pressed : P.input },
        disabled && styles.off,
      ]}
    >
      <Text style={styles.headerLabel}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  screen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5, backgroundColor: P.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  space: { flex: 1 },
  title: { flex: 1, color: P.foreground, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  undo: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  headerButton: { height: 44, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headerLabel: { color: P.foreground, fontSize: 15, fontWeight: '600' },
  stage: { flex: 1 },
  page: { flex: 1, backgroundColor: P.background },
  wait: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  // Takes the typing without being seen; the page draws the words (header comment).
  input: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, padding: 0, opacity: 0 },
  tools: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  toolRow: { flexDirection: 'row', gap: 2 },
  tool: { minWidth: 52, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 8, alignItems: 'center', gap: 3 },
  toolLabel: { color: P.muted, fontSize: 11 },
  colors: { flexDirection: 'row' },
  color: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  ring: { padding: 2.5, borderWidth: 2, borderColor: 'transparent', borderRadius: 17 },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: P.inputBorder },
  typingTools: { justifyContent: 'center', minHeight: 52, paddingTop: 4, paddingBottom: 4 },
  typingColors: { gap: 14 },
  typingColor: { width: 44 },
}));
