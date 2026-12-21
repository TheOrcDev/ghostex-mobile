import ExpoModulesCore
import ExpoNotifications
import Foundation
import UIKit
import UserNotifications

private let openNotificationSettingsEvent = "onOpenNotificationSettings"

/// Bridges iOS's `userNotificationCenter(_:openSettingsFor:)` callback (the "Ghostex Notification Settings"
/// link iOS shows on Ghostex's notification settings) into JavaScript, including cold starts where iOS invokes
/// the delegate before JavaScript registers its listener.
///
/// Registers as a `NotificationDelegate` on `expo-notifications`'s `NotificationCenterManager.shared` so the
/// shared `UNUserNotificationCenter` delegate chain stays intact. A future native push delegate that replaces
/// `expo-notifications` can call `GhostexNotificationSettingsBridge.shared.noteOpenSettings()` directly.
public final class GhostexNotificationSettingsBridge: NSObject, NotificationDelegate {
  public static let shared = GhostexNotificationSettingsBridge()

  private let lock = NSLock()
  private var installed = false
  private var pendingOpen = false
  private var observing = false
  private weak var module: GhostexNotificationSettingsModule?

  private override init() {
    super.init()
  }

  /// Registers this bridge with `NotificationCenterManager.shared` once per process.
  public func install() {
    let shouldRegister = locked { () -> Bool in
      guard !installed else { return false }
      installed = true
      return true
    }
    guard shouldRegister else { return }
    NotificationCenterManager.shared.addDelegate(self)
  }

  /// `NotificationDelegate` callback forwarded by `NotificationCenterManager.shared`.
  public func openSettings(_ notification: UNNotification?) {
    noteOpenSettings()
  }

  /// Records or delivers a request to open Ghostex's in-app notification settings screen.
  /// Safe to call from any thread and before JavaScript starts listening.
  public func noteOpenSettings() {
    let shouldDispatch = locked { () -> Bool in
      if observing, module != nil {
        return true
      }
      pendingOpen = true
      return false
    }
    guard shouldDispatch else { return }
    DispatchQueue.main.async {
      self.deliverToActiveModule()
    }
  }

  private func deliverToActiveModule() {
    let target: GhostexNotificationSettingsModule? = locked {
      if observing, let current = module {
        return current
      }
      pendingOpen = true
      return nil
    }
    target?.emitOpenSettings()
  }

  fileprivate func attach(_ candidate: GhostexNotificationSettingsModule) {
    locked {
      module = candidate
      observing = false
    }
  }

  fileprivate func detach(_ candidate: GhostexNotificationSettingsModule) {
    locked {
      if module === candidate {
        module = nil
        observing = false
      }
    }
  }

  fileprivate func setObserving(_ active: Bool, for candidate: GhostexNotificationSettingsModule) {
    let shouldFlush = locked { () -> Bool in
      guard module === candidate else { return false }
      observing = active
      if active, pendingOpen {
        pendingOpen = false
        return true
      }
      return false
    }
    guard shouldFlush else { return }
    DispatchQueue.main.async {
      self.deliverToActiveModule()
    }
  }

  fileprivate func consumePendingOpen() -> Bool {
    locked {
      let hadPending = pendingOpen
      pendingOpen = false
      return hadPending
    }
  }

  private func locked<Result>(_ body: () -> Result) -> Result {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }
}

/// Installs the settings bridge before launch completes so a cold launch from iOS Settings is buffered
/// before React Native boots.
public class GhostexNotificationSettingsAppDelegate: ExpoAppDelegateSubscriber {
  public func subscriberDidRegister() {
    GhostexNotificationSettingsBridge.shared.install()
  }

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    GhostexNotificationSettingsBridge.shared.install()
    return true
  }
}

/// JavaScript's door to iOS's in-app notification settings callback.
public final class GhostexNotificationSettingsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GhostexNotificationSettings")

    Events(openNotificationSettingsEvent)

    OnCreate {
      GhostexNotificationSettingsBridge.shared.install()
      GhostexNotificationSettingsBridge.shared.attach(self)
    }

    OnStartObserving(openNotificationSettingsEvent) {
      GhostexNotificationSettingsBridge.shared.setObserving(true, for: self)
    }

    OnStopObserving(openNotificationSettingsEvent) {
      GhostexNotificationSettingsBridge.shared.setObserving(false, for: self)
    }

    OnDestroy {
      GhostexNotificationSettingsBridge.shared.detach(self)
    }

    Function("consumePendingOpenSettings") { () -> Bool in
      GhostexNotificationSettingsBridge.shared.consumePendingOpen()
    }
  }

  fileprivate func emitOpenSettings() {
    sendEvent(openNotificationSettingsEvent, [:])
  }
}
