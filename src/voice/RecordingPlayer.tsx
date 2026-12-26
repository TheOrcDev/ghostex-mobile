/**
 * Plays one recording, unseen: a page that holds the sound and starts it as it loads. Taking the component away stops
 * it.
 *
 * CDXC:Dictate 2026-12-24 WHY:
 * The phone's native code plays only a call's live sound, and a native player would wait for the next app build, so the
 * sound plays in the web view the app already ships. The page turns the bytes into a blob first: iPhone's web view asks
 * a sound's address for pieces of it, which a data address can't answer.
 */

import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

function playerPage(mime: string, base64: string): string {
  return `<!doctype html><html><body><script>
(function () {
  function say(word) { window.ReactNativeWebView.postMessage(word); }
  try {
    var bytes = Uint8Array.from(atob('${base64}'), function (character) { return character.charCodeAt(0); });
    var player = new Audio(URL.createObjectURL(new Blob([bytes], { type: '${mime}' })));
    player.addEventListener('ended', function () { say('ended'); });
    player.addEventListener('error', function () { say('failed'); });
    player.play().catch(function () { say('failed'); });
  } catch (error) { say('failed'); }
})();
</script></body></html>`;
}

export function RecordingPlayer({
  mime,
  base64,
  onEnd,
}: {
  mime: string;
  base64: string;
  /** The sound ended (`true`) or could not play. */
  onEnd: (played: boolean) => void;
}) {
  const source = useMemo(() => ({ html: playerPage(mime, base64) }), [mime, base64]);
  return (
    <View
      style={styles.unseen}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <WebView
        source={source}
        originWhitelist={['*']}
        javaScriptEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        onMessage={(event) => onEnd(event.nativeEvent.data === 'ended')}
        onError={() => onEnd(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // One point, not none: a web view without a size may not load.
  unseen: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
