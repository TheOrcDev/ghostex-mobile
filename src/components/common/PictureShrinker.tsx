/**
 * Makes a photo small enough to send and store, in a hidden page's canvas: the phone has no image resizer of its own,
 * and the page is the WebView the app already ships, so this stays an over-the-air change.
 */

import * as ImagePicker from 'expo-image-picker';
import { useRef } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

/** Opens the photo picker with its square crop. The picture as a data URL, or null when none was picked. */
export async function pickSquarePicture(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    base64: true,
    // Below 1 so iOS hands HEIC photos over as JPEG.
    quality: 0.8,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined || asset.base64 == null || asset.base64.length === 0) return null;
  return `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}`;
}

/**
 * The hidden page: draws the picture it is sent on a square canvas and answers its data URL. A see-through picture
 * stays a PNG, drawn smaller until it fits, because a JPEG would turn its clear parts black.
 */
const page = (side: number, maxChars: number, keepsClear: boolean): string => `<!doctype html><html><body><script>
function shrink(source) {
  var image = new Image();
  image.onload = function () {
    var side = Math.min(image.width, image.height);
    var canvas = document.createElement('canvas');
    var draw = function (size) {
      canvas.width = size;
      canvas.height = size;
      canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    };
    var seeThrough = function () {
      var pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (var at = 3; at < pixels.length; at += 4) if (pixels[at] < 255) return true;
      return false;
    };
    draw(${side});
    var answer = ${keepsClear} ? canvas.toDataURL('image/png') : '';
    if (${keepsClear} && answer.length > ${maxChars} && seeThrough()) {
      for (var size = ${side} * 0.75; answer.length > ${maxChars} && size >= 48; size *= 0.75) {
        draw(Math.round(size));
        answer = canvas.toDataURL('image/png');
      }
    }
    if (!answer || answer.length > ${maxChars}) {
      draw(${side});
      answer = canvas.toDataURL('image/jpeg', 0.82);
    }
    window.ReactNativeWebView.postMessage(answer);
  };
  image.onerror = function () { window.ReactNativeWebView.postMessage('error'); };
  image.src = source;
}
document.addEventListener('message', function (event) { shrink(event.data); });
window.addEventListener('message', function (event) { shrink(event.data); });
</script></body></html>`;

/** Shrinks `source` to `side` pixels; `onDone` gets its data URL, or null when it cannot be used. */
export default function PictureShrinker({
  source,
  side,
  maxChars,
  keepsClear = false,
  onDone,
}: {
  source: string;
  side: number;
  maxChars: number;
  /** A PNG when it fits in `maxChars`, so a logo keeps its see-through parts. */
  keepsClear?: boolean;
  onDone: (picture: string | null) => void;
}) {
  const view = useRef<WebView<object>>(null);
  return (
    <View style={{ width: 1, height: 1, opacity: 0, position: 'absolute' }} pointerEvents="none">
      <WebView
        ref={view}
        originWhitelist={['*']}
        source={{ html: page(side, maxChars, keepsClear) }}
        onLoadEnd={() => view.current?.postMessage(source)}
        onMessage={(event: WebViewMessageEvent) => {
          const picture = event.nativeEvent.data;
          onDone(/^data:image\/(png|jpeg);base64,/.test(picture) && picture.length <= maxChars ? picture : null);
        }}
      />
    </View>
  );
}
