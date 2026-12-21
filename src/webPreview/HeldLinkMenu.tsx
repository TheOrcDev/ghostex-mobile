/**
 * The menu a held link opens in a web page on the phone (webPreview/linkLongPress.ts): Open link in
 * default browser and Copy link. Web Preview (Live pages, sites, dev servers) and Files' pages use it.
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Linking } from 'react-native';

import { showAlert } from '../components/common/dialog/alert';
import ContextMenu, { type ContextMenuItem } from '../components/sessions/ContextMenu';
import { WebPreviewCopy } from '../copy';
import { heldLinkFromMessage } from './linkLongPress';
import { isLoopbackHost, parseHttpUrl } from './urls';

export function useHeldLinkMenu(): { takeMessage: (data: string) => boolean; menu: ReactNode } {
  const [heldLink, setHeldLink] = useState<string | null>(null);
  const takeMessage = useCallback((data: string): boolean => {
    const href = heldLinkFromMessage(data);
    if (href === null) return false;
    setHeldLink(href);
    return true;
  }, []);
  const items = useMemo<ContextMenuItem[]>(() => {
    if (heldLink === null) return [];
    const parsed = parseHttpUrl(heldLink);
    // The computer's own localhost is out of reach of the phone's browser.
    const opensElsewhere = parsed === null ? /^mailto:/iu.test(heldLink) : !isLoopbackHost(parsed.host);
    const open: ContextMenuItem[] = opensElsewhere
      ? [
          {
            kind: 'item',
            key: 'open-default-browser',
            label: WebPreviewCopy.openLinkInDefaultBrowser,
            onPress: () => {
              setHeldLink(null);
              void Linking.openURL(heldLink).catch(() => {
                showAlert(WebPreviewCopy.previewTitle, WebPreviewCopy.openInBrowserFailed);
              });
            },
          },
        ]
      : [];
    return [
      ...open,
      {
        kind: 'item',
        key: 'copy-link',
        label: WebPreviewCopy.copyLink,
        onPress: () => {
          setHeldLink(null);
          void Clipboard.setStringAsync(heldLink);
        },
      },
    ];
  }, [heldLink]);
  const menu =
    heldLink === null ? null : <ContextMenu visible title={heldLink} items={items} onClose={() => setHeldLink(null)} />;
  return { takeMessage, menu };
}
