/**
 * The look every toast on the phone shares with the desktop's (`apps/desktop/src/app/window/toast.rs`): a neutral
 * card with a small dot in a toned-down colour of its kind, a title and a short detail, and its action as the word
 * alone behind a thin divider.
 *
 * CDXC:AppModal 2026-12-22 DECISION:
 * User: "i want a 2 line toast that has undo button and green", then "maybe we also need to tone that green down
 * please just do a dot with the color of each toast instead of coloring bg of the toast which i think looks worse".
 * On the toast options page they picked "Dot" and "Text button"; the phone matches the desktop. The phone has no
 * hover to show a cut detail in full, so a detail keeps two lines here where the desktop keeps one.
 */

/** What a toast is about: its dot's colour. */
export type ToastKind = 'info' | 'success' | 'warning' | 'error';

const DOT_DARK: Record<ToastKind, string> = {
  info: '#6f9fd8',
  success: '#56b37d',
  warning: '#d4a64a',
  error: '#de7470',
};

const DOT_LIGHT: Record<ToastKind, string> = {
  info: '#3a6fc4',
  success: '#2e8b57',
  warning: '#b07d16',
  error: '#c4463f',
};

export function toastDotColor(kind: ToastKind, light: boolean): string {
  return (light ? DOT_LIGHT : DOT_DARK)[kind];
}

/** The card's colours, solid on every background. */
export function toastCardColors(light: boolean): {
  background: string;
  border: string;
  divider: string;
  title: string;
  detail: string;
  pressed: string;
} {
  return light
    ? {
        background: '#ffffff',
        border: 'rgba(0,0,0,0.09)',
        divider: 'rgba(0,0,0,0.12)',
        title: '#18181b',
        detail: 'rgba(0,0,0,0.56)',
        pressed: 'rgba(0,0,0,0.08)',
      }
    : {
        background: '#1d1d20',
        border: 'rgba(255,255,255,0.09)',
        divider: 'rgba(255,255,255,0.12)',
        title: '#ececee',
        detail: 'rgba(255,255,255,0.6)',
        pressed: 'rgba(255,255,255,0.1)',
      };
}

/** The shadow under the card. */
export function toastShadow(light: boolean) {
  return {
    shadowColor: '#000000',
    shadowOpacity: light ? 0.12 : 0.5,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  } as const;
}

export const TOAST_DOT_SIZE = 7;
