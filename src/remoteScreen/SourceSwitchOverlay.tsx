/**
 * Empty-picture states while switching displays/windows (opening, failed, or 8 s timeout)
 * or when a watched window closes or becomes protected. Never keeps old pixels on screen.
 */

import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { Appearance } from '../theme/useAppearance';
import { SnapshotCopy } from './snapshotCopy';
import { DeckButton, RemoteScreenIcon, useRemoteScreenAppearance, viewerFg55, viewerFg74 } from './ui';

export type SourceSwitchOverlayProps =
  | {
      kind: 'opening';
      label: string;
      timedOut: boolean;
      failed?: boolean;
      onGoBack: () => void;
      height?: number;
    }
  | {
      kind: 'closed' | 'protected';
      onPickAnother: () => void;
      height?: number;
    };

export default function SourceSwitchOverlay(props: SourceSwitchOverlayProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg55 = viewerFg55(appearance);

  if (props.kind !== 'opening') {
    const isProtected = props.kind === 'protected';
    return (
      <View
        testID={isProtected ? 'source-switch-protected' : 'source-switch-closed'}
        style={[styles.box, props.height !== undefined ? { height: props.height } : null]}
      >
        <RemoteScreenIcon name={isProtected ? 'lock' : 'browser-x'} size={34} color={fg55} strokeWidth={1.5} />
        <Text style={styles.title}>
          {isProtected ? SnapshotCopy.windowProtectedTitle : SnapshotCopy.windowClosedTitle}
        </Text>
        <Text style={styles.sub}>
          {isProtected ? SnapshotCopy.windowProtectedBody : SnapshotCopy.windowClosedBody}
        </Text>
        <DeckButton
          testID="source-switch-pick-another"
          label={SnapshotCopy.pickAnother}
          variant="primary"
          radius={12}
          onPress={props.onPickAnother}
          style={styles.button}
        />
      </View>
    );
  }

  const showFailure = props.timedOut || props.failed === true;

  return (
    <View
      testID={showFailure ? 'source-switch-failed' : 'source-switch-opening'}
      style={[styles.box, props.height !== undefined ? { height: props.height } : null]}
    >
      {showFailure ? (
        <>
          <RemoteScreenIcon name="alert-triangle" size={30} color={fg55} strokeWidth={1.6} />
          <Text style={styles.title}>{SnapshotCopy.couldntOpenSource(props.label)}</Text>
          <DeckButton
            testID="source-switch-go-back"
            label={SnapshotCopy.goBack}
            variant="neutral"
            radius={12}
            onPress={props.onGoBack}
            style={styles.button}
          />
        </>
      ) : (
        <>
          <ActivityIndicator size="small" color={appearance.foreground} />
          <Text style={styles.sub}>{SnapshotCopy.openingSource(props.label)}</Text>
        </>
      )}
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    box: {
      width: '100%',
      minHeight: 212,
      backgroundColor: '#0B0D10',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      gap: 10,
    },
    title: {
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      textAlign: 'center',
    },
    sub: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    button: {
      marginTop: 4,
      paddingHorizontal: 22,
      minHeight: 44,
    },
  });
};
