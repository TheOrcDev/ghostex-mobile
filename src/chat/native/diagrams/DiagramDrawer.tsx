/**
 * The hidden page that draws the chat's Mermaid diagrams, one after another (`diagramStore.ts`). It is there only
 * while the chat on screen has had a diagram to draw; nothing in it is ever seen.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useChatShown } from '../chatShown';
import {
  diagramFinished,
  diagramGivenUp,
  diagramInterrupted,
  diagramStarted,
  diagramsUnavailable,
  hasDiagramWork,
  nextDiagram,
  subscribeDiagrams,
} from './diagramStore';
import { diagramDrawerPage, type DrawerMessage } from './page';

/** How long the drawing code may take to load, and one diagram to be drawn. */
const LOAD_TIMEOUT_MS = 20_000;
const DRAW_TIMEOUT_MS = 12_000;

/** One per chat; only the chat on screen draws. */
export function DiagramDrawer() {
  const shown = useChatShown();
  const work = useSyncExternalStore(subscribeDiagrams, hasDiagramWork);
  const [needed, setNeeded] = useState(false);
  const [page, setPage] = useState(0);
  // The page is let go (a diagram it never finished, or the phone ended it); the next diagram starts a new one.
  const end = useCallback(() => {
    setNeeded(false);
    setPage((current) => current + 1);
  }, []);
  if (shown && work && !needed) setNeeded(true);
  if (!shown && needed) setNeeded(false);
  if (!shown || !needed) return null;
  return <DrawerPage key={page} onEnd={end} />;
}

function DrawerPage({ onEnd }: { onEnd: () => void }) {
  const html = useMemo(() => diagramDrawerPage(), []);
  const webView = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const [drawing, setDrawing] = useState<string | null>(null);
  const drawingRef = useRef<string | null>(null);
  const draws = (key: string | null) => {
    drawingRef.current = key;
    setDrawing(key);
  };
  const next = useSyncExternalStore(subscribeDiagrams, () => nextDiagram());

  useEffect(() => diagramInterrupted, []);

  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => {
      diagramsUnavailable();
      onEnd();
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [onEnd, ready]);

  useEffect(() => {
    if (!ready || drawing !== null || next === null) return;
    diagramStarted(next.key);
    draws(next.key);
    webView.current?.injectJavaScript(`window.gxDraw(${JSON.stringify(next)}); true;`);
  }, [drawing, next, ready]);

  // A diagram that keeps the page busy is given up on, with the page it holds.
  useEffect(() => {
    if (drawing === null) return;
    const timer = setTimeout(() => {
      diagramGivenUp(drawing);
      onEnd();
    }, DRAW_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [drawing, onEnd]);

  const receive = (event: WebViewMessageEvent) => {
    let message: DrawerMessage;
    try {
      message = JSON.parse(event.nativeEvent.data) as DrawerMessage;
    } catch {
      return;
    }
    if (message.type === 'ready') {
      setReady(true);
      return;
    }
    if (message.key !== drawingRef.current) return;
    diagramFinished(
      message.key,
      message.type === 'drawn'
        ? {
            state: 'drawn',
            svg: message.svg,
            width: message.width,
            height: message.height,
            picture: message.picture,
          }
        : null
    );
    draws(null);
  };
  const stopped = () => {
    if (drawingRef.current !== null) diagramGivenUp(drawingRef.current);
    onEnd();
  };

  return (
    <View style={styles.host} pointerEvents='none' importantForAccessibility='no-hide-descendants'>
      <WebView<object>
        ref={webView}
        source={{ html }}
        originWhitelist={['about:blank']}
        javaScriptEnabled
        onMessage={receive}
        onRenderProcessGone={stopped}
        onContentProcessDidTerminate={stopped}
        style={styles.page}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Nearly transparent and laid out, as the chat core's page is (ChatCoreWebView.tsx): some Android versions stop a
  // fully hidden page.
  host: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0.01 },
  page: { width: 1, height: 1, backgroundColor: 'transparent' },
});
