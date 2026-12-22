import Foundation
import UIKit

/// Watches iOS screen recording and mirroring (`UIScreen.capturedDidChangeNotification`) and calls
/// `onChange` whenever the captured state flips.
///
/// CDXC:ScreenshotMode SEE-ALSO: src/settingsSync/broadcastMode.ts,
/// modules/ghostex-native/android/src/main/java/expo/modules/ghostexnative/GhostexScreenCaptureObserver.kt.
@MainActor
final class GhostexScreenCaptureObserver {
    private var token: NSObjectProtocol?
    private var lastCaptured: Bool?

    init(onChange: @escaping @MainActor (Bool) -> Void) {
        let initial = Self.isCapturedNow()
        self.lastCaptured = initial
        self.token = NotificationCenter.default.addObserver(
            forName: UIScreen.capturedDidChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                let captured = Self.isCapturedNow()
                if self.lastCaptured == captured { return }
                self.lastCaptured = captured
                onChange(captured)
            }
        }
    }

    func close() {
        if let token {
            NotificationCenter.default.removeObserver(token)
            self.token = nil
        }
    }

    /// True while any connected window scene screen or UIScreen is being recorded or mirrored.
    static func isCapturedNow() -> Bool {
        let sceneScreens = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .map(\.screen)
        if !sceneScreens.isEmpty {
            return sceneScreens.contains { $0.isCaptured }
        }
        return UIScreen.screens.contains { $0.isCaptured }
    }
}
