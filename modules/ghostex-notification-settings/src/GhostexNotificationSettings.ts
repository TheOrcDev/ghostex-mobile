import { NativeModule, requireOptionalNativeModule } from 'expo';

/**
 * Bridges iOS's in-app notification settings callback (`userNotificationCenter(_:openSettingsFor:)`, the
 * "Ghostex Notification Settings" link iOS shows on Ghostex's notification settings) into the app.
 * Optional on purpose: it exists only on iOS (null on Android) and in native builds that include it.
 */
type NotificationSettingsEvents = {
  onOpenNotificationSettings: () => void;
};

declare class GhostexNotificationSettingsModule extends NativeModule<NotificationSettingsEvents> {
  /** Returns true once if iOS asked to open notification settings before JavaScript started listening. */
  consumePendingOpenSettings(): boolean;
}

export const GhostexNotificationSettings =
  requireOptionalNativeModule<GhostexNotificationSettingsModule>('GhostexNotificationSettings');
