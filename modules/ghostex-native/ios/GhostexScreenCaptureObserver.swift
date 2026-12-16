import Foundation
import UIKit

/// Watches iOS screen recording and mirroring (`UIScreen.capturedDidChangeNotification`) and calls
/// `onChange` whenever the captured state flips.
///
/// CDXC:ScreenshotMode 2026-12-16 DECISION:
/// User (Q28): Broadcast mode turns on automatically when the phone records or mirrors its screen,
/// and turns off automatically only when the same source turned it on (`phoneCapture:<phoneId>`).
/// SEE-ALSO: src/settingsSync/broadcastMode.ts,
/// modules/ghostex-native/android/src/main/java/expo/modules/ghostexnative/GhostexScreenCaptureObserver.kt.
final class GhostexScreenCaptureObserver {
    private var token: NSObjectProtocol?
    private var lastCaptured: Bool?

    init(onChange: @escaping (Bool) -> Void) {
        let initial = Self.isCapturedNow()
        self.lastCaptured = initial
        self.token = NotificationCenter.default.addObserver(
            forName: UIScreen.capturedDidChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            let captured = Self.isCapturedNow()
            if self.lastCaptured == captured { return }
            self.lastCaptured = captured
            onChange(captured)
        }
    }

    func close() {
        if let token {
            NotificationCenter.default.removeObserver(token)
            self.token = nil
        }
    }

    deinit {
        close()
    }

    /// True while any connected window scene screen or UIScreen is being recorded or mirrored.
    @MainActor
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
