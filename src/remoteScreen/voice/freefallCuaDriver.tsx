/**
 * The notice that the computer's Cua driver is behind, in the Freefall tab: Update, its progress and its result, and
 * Not now. gxserver decides when it shows and runs the update on the computer.
 *
 * SEE-ALSO: server/src/freefall/cua_driver.rs (the rules), packages/gx-protocol/src/freefall.rs (`FreefallCuaDriver`, the
 * same words on the desktop).
 */

import { ActivityIndicator, Text, View } from 'react-native';

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import { DeckButton } from '../ui';
import type { VoiceDockStyles } from './dockStyles';
import type { FreefallCuaDriver } from './freefallApi';

function cuaDriverTitle(notice: FreefallCuaDriver): string {
  switch (notice.state) {
    case 'updating':
      return RemoteScreenVoiceCopy.cuaDriverUpdatingTitle;
    case 'updated':
      return RemoteScreenVoiceCopy.cuaDriverUpdatedTitle;
    case 'failed':
      return RemoteScreenVoiceCopy.cuaDriverFailedTitle;
    default:
      return RemoteScreenVoiceCopy.cuaDriverBehindTitle;
  }
}

function cuaDriverBody(notice: FreefallCuaDriver): string {
  const current = notice.current ?? '';
  const latest = notice.latest ?? '';
  switch (notice.state) {
    case 'updating':
      return `${notice.step ?? RemoteScreenVoiceCopy.cuaDriverGettingReady}…`;
    case 'updated':
      return RemoteScreenVoiceCopy.cuaDriverUpdatedBody(current);
    case 'failed':
      return notice.message ?? '';
    default:
      return notice.betterBrowserControl
        ? RemoteScreenVoiceCopy.cuaDriverBetterBrowsers(latest, current)
        : RemoteScreenVoiceCopy.cuaDriverNewerVersion(latest, current);
  }
}

export function FreefallCuaDriverCard({
  notice,
  appearance,
  styles,
  onUpdate,
  onDismiss,
}: {
  notice: FreefallCuaDriver;
  appearance: Appearance;
  styles: VoiceDockStyles;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  const updating = notice.state === 'updating';
  const updated = notice.state === 'updated';
  return (
    <View testID="freefall-cua-driver-card" style={styles.cuaDriverCard}>
      <View style={styles.confirmHeader}>
        <View style={styles.confirmTextCol}>
          <Text style={styles.cuaDriverTitle}>{cuaDriverTitle(notice)}</Text>
          <Text style={styles.cuaDriverBody}>{cuaDriverBody(notice)}</Text>
        </View>
        {updating ? <ActivityIndicator size="small" color={appearance.foreground} /> : null}
      </View>
      {updating ? null : (
        <View style={styles.confirmButtons}>
          <DeckButton
            testID="freefall-cua-driver-dismiss"
            label={updated ? RemoteScreenVoiceCopy.cuaDriverDone : RemoteScreenVoiceCopy.cuaDriverNotNow}
            onPress={onDismiss}
            variant="neutral"
            radius={12}
            style={styles.confirmBtn}
          />
          {updated ? null : (
            <DeckButton
              testID="freefall-cua-driver-update"
              label={notice.state === 'failed' ? RemoteScreenVoiceCopy.tryAgain : RemoteScreenVoiceCopy.cuaDriverUpdate}
              onPress={onUpdate}
              variant="primary"
              radius={12}
              style={styles.confirmBtn}
            />
          )}
        </View>
      )}
    </View>
  );
}
