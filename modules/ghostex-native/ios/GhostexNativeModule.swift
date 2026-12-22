//
//  GhostexNativeModule.swift
//  GhostexNative
//
//  Expo module implementing the ghostex-mobile native contract
//  (docs/ARCHITECTURE.md). PTY bytes never cross the JS bridge: the SSH shell
//  channel is piped into libghostty entirely natively.
//

import Foundation
import UIKit
import ExpoModulesCore
import Darwin
import AudioToolbox
import AVFoundation
import GameController
import Tailcatbridge

// MARK: - Records

struct SshConfigRecord: Record {
    @Field var host: String = ""
    @Field var port: Int = 22
    @Field var username: String = ""
    @Field var password: String?
    @Field var privateKey: String?
    @Field var passphrase: String?
    /// Send SSH protocol keep-alive packets on this connection.
    @Field var keepAliveEnabled: Bool = true
    /// Keep-alive interval in seconds (10-120). Ignored when disabled.
    @Field var keepAliveIntervalSec: Int = 30
    /// tailcat peer token. When non-empty the connection dials a tailcat loopback
    /// forward instead of host:port; host-key identity still uses host:port.
    @Field var tailcatToken: String = ""
    /// `none` authenticates with the SSH "none" method only (Tailscale SSH); else `credentials`.
    @Field var authMethod: String = "credentials"
    /// Seconds the TCP connect may take before this connect gives up; 0 keeps the default. Only the
    /// connect: the SSH handshake and login keep their own time (`supportsDialTimeout`).
    @Field var dialTimeoutSec: Int = 0
}

struct OpenTerminalOptionsRecord: Record {
    @Field var command: String?
    @Field var termType: String?
    @Field var fontSize: Double?
    /// True for `ghostex attach` (zmx-backed) sessions. The Android module runs its
    /// post-attach viewport refresh off this; iOS refreshes explicitly via
    /// refreshTerminalViewport after the JS-visible-ready delay.
    @Field var zmxBacked: Bool = false
    /// Scrollback row limit for newly created buffers: 500...20000 in 500-row steps.
    @Field var scrollbackRows: Int = 2000
    /// The JavaScript tab this terminal belongs to; a reattach keeps it, a tab opened anew gets a new one.
    @Field var tabToken: String?
}

struct TerminalRuntimeSettingsRecord: Record {
    @Field var autoScroll: Bool = true
    @Field var cursorStyle: String = "bar"
    @Field var cursorBlink: Bool = true
    /// Sent for both platforms; only Android reads it (whether a tap brings the keyboard). On iOS no tap does.
    @Field var softKeyboardEnabled: Bool = true
    @Field var openUrlsOnTap: Bool = true
    /// The resolved terminal colours (`TerminalColors` in GhostexNative.types.ts); absent keeps the unthemed look.
    @Field var colors: TerminalColorsRecord?
    /// Broadcast mode flag (accepted for cross-platform TerminalRuntimeSettings parity; iOS covers Ghostty views in JS).
    @Field var broadcastMode: Bool = false
    @Field var broadcastKnownHosts: [String] = []
    @Field var broadcastKnownUsernames: [String] = []
    @Field var broadcastKnownEmails: [String] = []
}

struct TerminalColorsRecord: Record {
    @Field var light: Bool = false
    @Field var background: String = "#000000"
    @Field var foreground: String?
    @Field var cursor: String?
    @Field var cursorText: String?
    @Field var selectionBackground: String?
    @Field var palette: [String] = []
}

struct KeyModifiersRecord: Record {
    @Field var ctrl: Bool = false
    @Field var alt: Bool = false
    @Field var shift: Bool = false
    @Field var cmd: Bool = false
    @Field var ctrlLocked: Bool = false
    @Field var altLocked: Bool = false
    @Field var shiftLocked: Bool = false
}

/// What a `sendText` sends, for the not-sent sign: `kind` "text" (the pad's text editor) or "link" with the upload's
/// `title`. A call without it is not counted.
struct SentTextRecord: Record {
    @Field var kind: String = ""
    @Field var title: String?
}

/// What `voiceStart` opens (gxserver's `/api/voice`, GhostexVoice.swift).
struct VoiceStartOptionsRecord: Record {
    @Field var mode: String = "conversation"
    @Field var localPort: Int = 0
    @Field var authToken: String = ""
    @Field var title: String = ""
    @Field var provider: String?
    @Field var language: String?
    @Field var focus: String?
}

/// The chat Read aloud's Voice mode reads (Android's notification; iOS has none).
struct ReadAloudModeRecord: Record {
    @Field var title: String = ""
    @Field var machineId: String = ""
    @Field var sessionId: String = ""
    @Field var reconnecting: String?
}

/// A voice event for `sendEvent`, which takes no nil values: a missing value becomes null.
private func eventPayload(_ event: [String: Any?]) -> [String: Any] {
    event.mapValues { $0 ?? NSNull() }
}

final class TailcatClientKeyException: GenericException<String> {
    override var reason: String { "Could not load the Easy Connect client key. (\(param))" }
}

/// Who takes a shell that `openTerminal` started, decided once it has started.
private enum StartedShellOwner {
    /// The open's entry, still the live one under its key on the machine's current connection.
    case entry
    /// Nobody: the terminal was closed, or a newer open took its key.
    case superseded
    /// Nobody: `disconnect` took the entry down with its machine's connection.
    case disconnected
    /// Nobody: the entry is still registered, but its connection was replaced or dropped.
    case staleConnection
}

// MARK: - Module

public class GhostexNativeModule: Module {
    /// The system sound ids `playSound` made, by file name; guarded by `soundIDsLock`.
    private var soundIDs: [String: SystemSoundID] = [:]
    private let soundIDsLock = NSLock()
    /// The bar layout observation this module instance started (`observeBarLayout`), set on the main queue.
    private var barObservationID: Int?
    /// The system notifications that move the bar observation to another window, held while JS listens
    /// to `onBarLayoutChange` (OnStartObserving / OnStopObserving); this instance's own, so a stale
    /// instance's teardown never removes a newer instance's.
    private var barWindowObservers: [NSObjectProtocol] = []
    private let barWindowObserversLock = NSLock()
    /// The share sheets this module instance started (`shareFile`) that are not over yet; ended at OnDestroy.
    private let shareSheets = GhostexShareSheets()
    /// Sends `onNetworkChanged` while JS listens to it (OnStartObserving / OnStopObserving).
    private var networkObserver: GhostexNetworkObserver?
    /// Sends `onScreenCaptureChange` while JS listens to it (OnStartObserving / OnStopObserving).
    private var screenCaptureObserver: GhostexScreenCaptureObserver?
    /// Which terminals may show the not-sent sign (main actor); this instance's own, so a reload starts without one.
    private let notSent = GhostexTerminalNotSent()

    /// Starts (`listening`) or ends following the app to another window for the bar observation.
    private func followBarWindows(_ listening: Bool) {
        barWindowObserversLock.lock()
        defer { barWindowObserversLock.unlock() }
        barWindowObservers.forEach(NotificationCenter.default.removeObserver)
        barWindowObservers = listening ? GhostexVerticalBar.windowChangeObservers() : []
    }

    /// Where `machineId`'s own Easy Connect key lives, beside the shared one (kept out of backups too).
    static func tailcatMachineKeyPath(_ machineId: String) throws -> String {
        guard let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            throw TailcatClientKeyException("Application Support is unavailable.")
        }
        let safe = String(machineId.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "_" })
        return support
            .appendingPathComponent("tailcat", isDirectory: true)
            .appendingPathComponent("machines", isDirectory: true)
            .appendingPathComponent("\(safe).key")
            .path
    }

    /// Loads (or creates) this phone's Easy Connect client key; see `tailcatClientPublicKey`.
    /// Application Support is private to the app, and the key stays out of backups: a restored
    /// phone pairs again, as it must for its SSH key.
    static func useTailcatClientKey() throws -> String {
        guard let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            throw TailcatClientKeyException("Application Support is unavailable.")
        }
        var dir = support.appendingPathComponent("tailcat", isDirectory: true)
        var bridgeError: NSError?
        let publicKey = TailcatbridgeUseClientKeyFile(dir.appendingPathComponent("client.key").path, &bridgeError)
        if let bridgeError {
            throw TailcatClientKeyException(bridgeError.localizedDescription)
        }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        return publicKey
    }

    public func definition() -> ModuleDefinition {
        Name("GhostexNative")

        // Before any tunnel exists, so every one uses this phone's saved key, not a throwaway one.
        OnCreate {
            do {
                _ = try GhostexNativeModule.useTailcatClientKey()
            } catch {
                NSLog("GhostexNative: could not load the Easy Connect client key: %@", "\(error)")
            }
        }

        Events(
            "onTerminalState",
            "onTerminalTitle",
            "onTerminalBell",
            "onFontSizeChange",
            "onKeyModifiersConsumed",
            "onTerminalInputNotSent",
            "onTerminalInputSent",
            "onTerminalGridChange",
            "onConnectionState",
            "onNetworkChanged",
            "onScreenCaptureChange",
            "onBarLayoutChange",
            "onVoiceEvent",
            "onSpeechEvent"
        )

        OnCreate { [weak self] in
            GhostexVoice.emitter = { event in self?.sendEvent("onVoiceEvent", eventPayload(event)) }
            GhostexVoiceRecorder.emitter = { event in self?.sendEvent("onVoiceEvent", eventPayload(event)) }
            GhostexSpeech.emitter = { event in self?.sendEvent("onSpeechEvent", eventPayload(event)) }
        }

        // The chat core's hidden WebView: post a script without waiting for the next frame
        // (GhostexWebViewPost).
        Function("postToWebView") { (viewTag: Int, script: String) in
            GhostexWebViewPost.post(appContext: self.appContext, viewTag: viewTag, script: script)
        }

        // MARK: Connection lifecycle

        AsyncFunction("connect") { (machineId: String, config: SshConfigRecord) async throws in
            let credentials = SSHCredentials(
                password: config.password,
                privateKey: config.privateKey,
                passphrase: config.passphrase,
                noneAuthOnly: config.authMethod == "none"
            )
            let connectionConfig = SSHConnectionConfig(
                machineId: machineId,
                host: config.host,
                port: config.port,
                username: config.username,
                credentials: credentials,
                keepAliveEnabled: config.keepAliveEnabled,
                keepAliveIntervalSec: config.keepAliveIntervalSec,
                tailcatToken: config.tailcatToken,
                dialTimeout: TimeInterval(max(0, config.dialTimeoutSec))
            )

            self.sendConnectionState(machineId, state: "connecting")

            let connection = SSHConnection(config: connectionConfig)
            do {
                try await connection.connect()
            } catch {
                let exception = ghostexException(from: error)
                self.sendConnectionState(
                    machineId,
                    state: "failed",
                    error: exception.reason,
                    errorCode: exception.code
                )
                throw exception
            }

            // A transport that dies by itself (a socket error, a send queue that failed, TCP keep-alives unanswered)
            // is said to JS, whose recovery replaces it; before, iOS only marked it dead and waited to be asked.
            await connection.setTransportDeadHandler { [weak self, weak connection] why in
                guard let connection, GhostexConnectionStore.shared.connection(for: machineId) === connection else {
                    return
                }
                self?.sendConnectionState(
                    machineId,
                    state: "disconnected",
                    error: why,
                    errorCode: GhostexErrorCode.unreachable.rawValue
                )
            }

            // Reconnecting with new config replaces the previous client.
            let previous = GhostexConnectionStore.shared.set(connection, for: machineId)
            if let previous {
                await previous.disconnect()
            }

            self.sendConnectionState(machineId, state: "connected")
        }

        AsyncFunction("disconnect") { (machineId: String) async throws in
            guard let connection = GhostexConnectionStore.shared.set(nil, for: machineId) else {
                self.sendConnectionState(machineId, state: "disconnected")
                return
            }

            // Tear down terminals bound to this machine first so their pumps
            // finish cleanly.
            await MainActor.run {
                for entry in GhostexTerminalRegistry.shared.entries(forMachineId: machineId) {
                    entry.removedByDisconnect = true
                    entry.teardown()
                    _ = GhostexTerminalRegistry.shared.remove(entry.sessionKey)
                    self.sendTerminalState(entry.sessionKey, state: "closed")
                }
            }

            await connection.disconnect()
            self.sendConnectionState(machineId, state: "disconnected")
        }

        AsyncFunction("isConnected") { (machineId: String) async -> Bool in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                return false
            }
            return await connection.isConnected
        }

        // Saved machines keep their forward alive across disconnects so reconnects skip the
        // rendezvous; only throwaway callers (Test Connection) stop theirs explicitly.
        AsyncFunction("stopTailcatForward") { (machineId: String) in
            TailcatbridgeStopForward(machineId)
        }

        // This build sends onNetworkChanged (an older iOS build has neither, so JS checks; src/app/networkChanges.ts).
        Function("emitsNetworkChanges") { () -> Bool in
            true
        }

        // This build sends onScreenCaptureChange and exposes isScreenCaptured (src/settingsSync/broadcastMode.ts).
        Function("emitsScreenCapture") { () -> Bool in
            true
        }

        AsyncFunction("isScreenCaptured") { () async -> Bool in
            await MainActor.run {
                GhostexScreenCaptureObserver.isCapturedNow()
            }
        }

        // This build takes `dialTimeoutSec` on connect (an older build has no such function, so JS checks;
        // src/machines/routeChoice.ts).
        Function("supportsDialTimeout") { () -> Bool in
            true
        }

        // The first language in Settings › General › Language & Region, as a lowercase primary subtag ("de" from
        // "de-DE"), or nil. Locale.current would follow the app's own languages, which are English only. A call's
        // `language` (src/voice/conversation.ts, deviceLanguage); an older build has no such function, so JS checks.
        Function("preferredLanguage") { () -> String? in
            guard let tag = Locale.preferredLanguages.first,
                  let primary = tag.split(separator: "-").first, !primary.isEmpty else { return nil }
            return primary.lowercased()
        }

        OnStartObserving("onNetworkChanged") { [weak self] in
            guard let self, self.networkObserver == nil else { return }
            self.networkObserver = GhostexNetworkObserver { [weak self] in
                self?.sendEvent("onNetworkChanged", [:])
            }
        }

        OnStopObserving("onNetworkChanged") { [weak self] in
            self?.networkObserver?.close()
            self?.networkObserver = nil
        }

        OnStartObserving("onScreenCaptureChange") { [weak self] in
            Task { @MainActor in
                guard let self, self.screenCaptureObserver == nil else { return }
                self.screenCaptureObserver = GhostexScreenCaptureObserver { [weak self] captured in
                    self?.sendEvent("onScreenCaptureChange", ["captured": captured])
                }
            }
        }

        OnStopObserving("onScreenCaptureChange") { [weak self] in
            Task { @MainActor in
                self?.screenCaptureObserver?.close()
                self?.screenCaptureObserver = nil
            }
        }

        // How the machine's Easy Connect tunnel reaches it, as the bridge's JSON
        // ("" until the bridge has checked); CDXC:RemotePairing 2026-11-06 in bridge.go.
        AsyncFunction("tailcatPath") { (machineId: String) -> String in
            TailcatbridgeForwardPath(machineId)
        }

        // Easy Connect pairing reaches the computer's gxserver API port through the
        // tunnel before any SSH machine exists, so it needs the forward on its own.
        // The rendezvous blocks for seconds on a cold start; keep it off the main thread.
        AsyncFunction("startTailcatForward") { (forwardId: String, address: String, remotePort: Int) async throws -> [String: Any] in
            var localPort = 0
            var bridgeError: NSError?
            let started = TailcatbridgeStartForward(forwardId, address, remotePort, &localPort, &bridgeError)
            guard started, localPort > 0 else {
                let detail = bridgeError?.localizedDescription ?? "the bridge returned no local port"
                throw GhostexException(
                    code: .unreachable,
                    reason: "Could not reach the computer through Easy Connect. (\(detail))"
                )
            }
            return ["localPort": localPort]
        }

        AsyncFunction("tailcatClientPublicKey") { () throws -> String in
            try GhostexNativeModule.useTailcatClientKey()
        }

        // CDXC:RemotePairing 2026-11-10: a key of the phone's own per computer, so two Easy Connect
        // computers on one relay never share a key (src/machines/easyConnectLinkKeyState.ts).
        AsyncFunction("tailcatMachineClientKey") { (machineId: String) throws -> String in
            var bridgeError: NSError?
            let publicKey = TailcatbridgeMachineClientKeyPublic(try GhostexNativeModule.tailcatMachineKeyPath(machineId), &bridgeError)
            if let bridgeError {
                throw TailcatClientKeyException(bridgeError.localizedDescription)
            }
            return publicKey
        }

        AsyncFunction("useTailcatMachineClientKey") { (machineId: String, enabled: Bool) throws in
            let path = enabled ? try GhostexNativeModule.tailcatMachineKeyPath(machineId) : ""
            var bridgeError: NSError?
            TailcatbridgeUseMachineClientKeyFile(machineId, path, &bridgeError)
            if let bridgeError {
                throw TailcatClientKeyException(bridgeError.localizedDescription)
            }
        }

        // GitHub #495: the approver key (GhostexApproverKey.swift).
        AsyncFunction("approverKeyPublic") { () throws -> String in
            try GhostexApproverKey.publicKey()
        }

        AsyncFunction("approverKeySign") { (payload: String, reason: String) throws -> String in
            try GhostexApproverKey.sign(payload, reason: reason)
        }

        AsyncFunction("isTailscaleConnected") { () -> Bool in
            self.hasTailscaleNetworkAddress()
        }

        // MARK: Non-interactive exec

        AsyncFunction("exec") { (machineId: String, command: String, timeoutMs: Double?) async throws -> [String: Any] in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                throw GhostexException(code: .notConnected, reason: "No connection for machine \(machineId)")
            }
            do {
                let timeout = timeoutMs.map { $0 / 1000.0 }
                let result = try await connection.execute(command, timeout: timeout)
                return self.execResultRecord(result)
            } catch {
                throw ghostexException(from: error)
            }
        }

        // `exec` with `input` written to the command's stdin, then EOF. Windows computers run
        // every PowerShell and WSL script this way (src/remote/commands.ts).
        AsyncFunction("execWithInput") { (machineId: String, command: String, input: String, timeoutMs: Double?) async throws -> [String: Any] in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                throw GhostexException(code: .notConnected, reason: "No connection for machine \(machineId)")
            }
            do {
                let timeout = timeoutMs.map { $0 / 1000.0 }
                let result = try await connection.execute(command, input: input, timeout: timeout)
                return self.execResultRecord(result)
            } catch {
                throw ghostexException(from: error)
            }
        }

        /*
         * The connection's channel bookkeeping, for the phone's recovery from closes the computer never answers. New
         * in this build: JS calls it only when it exists, so older apps keep working without it.
         */
        AsyncFunction("sshChannelStats") { (machineId: String) async -> [String: Any]? in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else { return nil }
            let stats = await connection.channelStats()
            return [
                "commandsRunning": stats.commandsRunning,
                "commandsClosing": stats.commandsClosing,
                "stuckCommandCloses": stats.stuckCommandCloses,
                "oldestStuckCloseMs": stats.oldestStuckCloseMs,
                "stuckOtherCloses": stats.stuckOtherCloses,
                "queuedSendBytes": stats.queuedSendBytes,
            ]
        }

        // MARK: Local port forwarding

        // SSH local port forwarding over the machine's existing connection: a loopback
        // listener here, one direct-tcpip channel per accepted connection. Nothing is
        // configured on the PC.
        /*
         * Rejected through the promise, not by throwing. Expo wraps a thrown
         * exception in a FunctionCallException whose `code` is
         * ERR_FUNCTION_CALL, which would hide E_PORT_NOT_LISTENING and
         * E_FORWARDING_PROHIBITED from JS and leave it matching on message text
         * that differs from Android's. `promise.reject` passes the exception —
         * and its contract code — through untouched, exactly as the Android
         * module does.
         */
        AsyncFunction("startPortForward") { (machineId: String, remotePort: Int, remoteHost: String?, promise: Promise) in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                promise.reject(
                    GhostexException(code: .notConnected, reason: "No connection for machine \(machineId)")
                )
                return
            }
            let host = remoteHost.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
                ?? SSHConnection.defaultForwardRemoteHost
            Task {
                do {
                    let localPort = try await connection.startPortForward(remotePort: remotePort, remoteHost: host)
                    promise.resolve(["localPort": localPort])
                } catch {
                    promise.reject(ghostexException(from: error))
                }
            }
        }

        // Teardown, so a machine with no connection resolves instead of failing the caller.
        AsyncFunction("stopPortForward") { (machineId: String, remotePort: Int) async in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                return
            }
            await connection.stopPortForward(remotePort: remotePort)
        }

        AsyncFunction("listPortForwards") { (machineId: String) async -> [[String: Any]] in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                return []
            }
            return await connection.listPortForwards().map {
                ["remotePort": $0.remotePort, "localPort": $0.localPort]
            }
        }

        // MARK: PTY terminal lifecycle

        AsyncFunction("openTerminal") { (sessionKey: String, machineId: String, opts: OpenTerminalOptionsRecord) async throws in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                throw GhostexException(code: .notConnected, reason: "No connection for machine \(machineId)")
            }
            guard await connection.isConnected else {
                throw GhostexException(code: .notConnected, reason: "Machine \(machineId) is not connected")
            }

            // Replace an existing entry with the same key.
            await MainActor.run {
                if let existing = GhostexTerminalRegistry.shared.remove(sessionKey) {
                    existing.teardown()
                }
            }

            self.sendTerminalState(sessionKey, state: "opening")

            let fontSize = TerminalDefaults.clampedFontSize(opts.fontSize ?? TerminalDefaults.defaultFontSize)
            let termType = opts.termType ?? "xterm-256color"
            let command = opts.command
            let scrollbackRows = opts.scrollbackRows
            guard TerminalDefaults.isValidScrollbackRows(scrollbackRows) else {
                throw GhostexException(
                    code: .channelFailed,
                    reason: "Invalid scrollbackRows: \(scrollbackRows)"
                )
            }

            // Create the terminal view + surface natively (custom I/O mode).
            let (entry, cols, rows) = try await MainActor.run {
                () throws -> (TerminalSessionEntry, Int, Int) in
                let registry = GhostexTerminalRegistry.shared
                let app = registry.sharedGhosttyApp()
                guard let ghosttyApp = app.app else {
                    throw GhostexException(code: .channelFailed, reason: "libghostty failed to initialize")
                }

                let entry = TerminalSessionEntry(
                    sessionKey: sessionKey,
                    machineId: machineId,
                    connection: connection,
                    fontSize: fontSize,
                    zmxBacked: opts.zmxBacked
                )

                // The new surface inherits scrollback-limit from the
                // app-level config at creation time.
                app.prepareAppConfigForSurfaceCreation(scrollbackRows: scrollbackRows)

                let view = GhosttyTerminalView(
                    frame: .zero,
                    worktreePath: NSTemporaryDirectory(),
                    ghosttyApp: ghosttyApp,
                    appWrapper: app,
                    command: nil,
                    fontSize: fontSize,
                    scrollbackRows: scrollbackRows,
                    useCustomIO: true
                )
                entry.view = view

                view.onTitleChange = { [weak self] title in
                    self?.sendEvent("onTerminalTitle", [
                        "sessionKey": sessionKey,
                        "title": title,
                    ])
                }
                view.onBell = { [weak self] in
                    self?.sendEvent("onTerminalBell", [
                        "sessionKey": sessionKey,
                    ])
                }
                view.onKeyModifiersConsumed = { [weak self] in
                    self?.sendEvent("onKeyModifiersConsumed", ["sessionKey": sessionKey])
                }
                view.onZoomAction = { [weak self, weak entry, weak view] action in
                    guard let entry, let view else { return nil }
                    let overrides = view.surfacePresentationOverrides.applyingZoom(action)
                    view.applyPresentationOverrides(overrides)
                    entry.fontSize = overrides.resolvedFontSize()
                    self?.sendEvent("onFontSizeChange", [
                        "sessionKey": entry.sessionKey,
                        "fontSize": entry.fontSize,
                    ])
                    return TerminalZoomResult(
                        presentationOverrides: overrides,
                        effectiveFontSize: overrides.resolvedFontSize()
                    )
                }
                view.onResize = { [weak self, weak entry] cols, rows in
                    guard let entry, let shellId = entry.shellId else { return }
                    let connection = entry.connection
                    Task {
                        try? await connection.resize(cols: cols, rows: rows, for: shellId)
                    }
                    if entry.explicitGrid == nil {
                        self?.sendEvent("onTerminalGridChange", [
                            "sessionKey": entry.sessionKey,
                            "cols": cols,
                            "rows": rows,
                        ])
                    }
                }

                // Surface write -> SSH channel, entirely natively.
                view.setupWriteCallback()
                view.writeCallback = { [weak entry] data in
                    guard let entry, let shellId = entry.shellId else { return }
                    let connection = entry.connection
                    Task {
                        try? await connection.write(data, to: shellId)
                    }
                }
                // Keys typed while the link is replaced (no channel yet, or it ended) are kept from Ghostty, counted for
                // the not-sent sign (never what was typed) and never sent later. Only the key paths ask; what the
                // terminal writes (keys already handed on, its own replies) is never counted.
                view.admitsKey = { [weak self, weak entry] key in
                    MainActor.assumeIsolated {
                        let linked = entry?.shellId != nil
                        guard let self else { return linked }
                        let (goesOn, report) = self.notSent.admit(key, sessionKey: sessionKey, linked: linked)
                        if let report { self.reportNotSent(report, sessionKey) }
                        return goesOn
                    }
                }
                view.reportsUnsentKeys = { [weak self] key in
                    MainActor.assumeIsolated {
                        guard let self, let report = self.notSent.lost(key, sessionKey: sessionKey) else { return }
                        self.reportNotSent(report, sessionKey)
                    }
                }
                view.linkIdentity = { [weak entry] in
                    MainActor.assumeIsolated { entry?.shellId.map { "\($0)" } }
                }
                view.tabToken = opts.tabToken
                self.notSent.opened(sessionKey)

                registry.register(entry)

                let size = view.terminalSize()
                let cols = size.map { max(Int($0.columns), 2) } ?? 80
                let rows = size.map { max(Int($0.rows), 2) } ?? 24
                return (entry, cols, rows)
            }

            // Open the PTY shell channel.
            let handle: ShellHandle
            do {
                handle = try await connection.startShell(
                    cols: cols,
                    rows: rows,
                    terminalType: termType,
                    startupCommand: command
                )
            } catch {
                // Only this open's own entry comes out. One that a close or a newer open of the
                // same key already removed has had its state sent, and a newer entry is not ours.
                let removedOwnEntry = await MainActor.run { () -> Bool in
                    entry.teardown()
                    return GhostexTerminalRegistry.shared.remove(entry)
                }
                let exception = ghostexException(from: error)
                if removedOwnEntry {
                    self.sendTerminalState(
                        sessionKey,
                        state: "failed",
                        error: exception.reason,
                        errorCode: exception.code
                    )
                }
                throw exception
            }

            // The shell started while the terminal may have been closed, its key taken by a newer
            // open, or its connection replaced or dropped. It goes to this entry only while the
            // entry is still the live one under its key on the connection that is still the
            // machine's; otherwise it is handed back to the connection that started it to be
            // closed, and no "open" is sent for it.
            let owner = await MainActor.run { () -> StartedShellOwner in
                let registry = GhostexTerminalRegistry.shared
                guard !entry.isClosed, registry.entry(for: sessionKey) === entry else {
                    return entry.removedByDisconnect ? .disconnected : .superseded
                }
                guard GhostexConnectionStore.shared.connection(for: machineId) === connection else {
                    registry.remove(entry)
                    entry.teardown()
                    return .staleConnection
                }

                // SSH channel bytes -> ghostty_surface_feed_data, entirely natively.
                entry.shellId = handle.id
                entry.pumpTask = Task { [weak self, weak entry] in
                    for await data in handle.stream {
                        guard let entry else { break }
                        await MainActor.run {
                            entry.view?.feedData(data)
                        }
                    }
                    // Stream finished: channel closed (EOF, error, or teardown).
                    guard let entry else { return }
                    let wasClosed = await MainActor.run { () -> Bool in
                        let closed = entry.isClosed
                        entry.shellId = nil
                        return closed
                    }
                    if !wasClosed {
                        self?.sendTerminalState(entry.sessionKey, state: "closed")
                    }
                }
                return .entry
            }

            switch owner {
            case .entry:
                self.sendTerminalState(sessionKey, state: "open")
            case .superseded:
                // Its terminal was closed or its key taken by a newer open, and that close or open
                // sent the key's state. The call resolves without an "open": the caller's tab is
                // gone or belongs to that newer open now, and a rejection would be taken for it.
                await connection.closeShell(handle.id)
            case .disconnected:
                // `disconnect` already sent "closed", which a tab that is still opening ignores; the
                // rejection is what ends its wait.
                await connection.closeShell(handle.id)
                throw GhostexException(code: .notConnected, reason: "Machine \(machineId) is not connected")
            case .staleConnection:
                await connection.closeShell(handle.id)
                let exception = GhostexException(code: .notConnected, reason: "Machine \(machineId) is not connected")
                self.sendTerminalState(
                    sessionKey,
                    state: "failed",
                    error: exception.reason,
                    errorCode: exception.code
                )
                throw exception
            }
        }

        AsyncFunction("closeTerminal") { (sessionKey: String) async in
            let hadEntry = await MainActor.run { () -> Bool in
                self.notSent.closed(sessionKey)
                guard let entry = GhostexTerminalRegistry.shared.remove(sessionKey) else {
                    return false
                }
                entry.teardown()
                return true
            }
            // Only a terminal that actually existed just closed. Announcing a
            // close for a key with no entry walks a tab that is mid-reopen back
            // to "Disconnected" for the moment before its new attach lands.
            if hadEntry {
                self.sendTerminalState(sessionKey, state: "closed")
            }
        }

        AsyncFunction("listTerminals") { () async -> [String] in
            await MainActor.run {
                GhostexTerminalRegistry.shared.sessionKeys()
            }
        }

        // MARK: Input

        // Rejected through the promise (like `startPortForward`) so `E_NOT_CONNECTED` reaches JS
        // intact instead of being wrapped in Expo's `ERR_FUNCTION_CALL`.
        AsyncFunction("sendText") { (sessionKey: String, text: String, sent: SentTextRecord?, promise: Promise) in
            Task { @MainActor in
                let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey)
                // A text that says what it is (the pad's text editor, an upload's link) passes the not-sent boundary:
                // without a link it is counted, kept from Ghostty and never sent later; the caller learns it was not
                // sent.
                if let sent, let item = GhostexTerminalUnsentKeys(sentText: sent.kind, title: sent.title) {
                    let linked = entry?.view != nil && entry?.shellId != nil
                    let (goesOn, report) = self.notSent.admit(item, sessionKey: sessionKey, linked: linked)
                    if let report { self.reportNotSent(report, sessionKey) }
                    guard goesOn else {
                        promise.reject(
                            GhostexException(code: .notConnected, reason: "Not sent: no link for session \(sessionKey)")
                        )
                        return
                    }
                }
                guard let entry, let view = entry.view else {
                    promise.reject(
                        GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                    )
                    return
                }
                view.sendText(text)
                promise.resolve(nil)
            }
        }

        // Bytes straight to the SSH channel: no bracketed-paste wrapping, no key
        // translation. The zmx display announcements (ZMX_VISIBLE / ZMX_HIDDEN)
        // must arrive verbatim on the attach client's stdin.
        AsyncFunction("sendRawInput") { (sessionKey: String, text: String) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let shellId = entry.shellId else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                let connection = entry.connection
                let data = Data(text.utf8)
                Task {
                    try? await connection.write(data, to: shellId)
                }
            }
        }

        AsyncFunction("sendKey") { (sessionKey: String, key: String, mods: KeyModifiersRecord?) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    // No terminal while its link is replaced: this key is not sent either.
                    let (_, report) = self.notSent.admit(
                        GhostexTerminalUnsentKeys(keyName: key),
                        sessionKey: sessionKey,
                        linked: false
                    )
                    if let report { self.reportNotSent(report, sessionKey) }
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }

                view.consumeKeyModifiersForAccessoryKey()

                var ghosttyMods: Ghostty.Input.Mods = []
                if let mods {
                    if mods.ctrl { ghosttyMods.insert(.ctrl) }
                    if mods.alt { ghosttyMods.insert(.alt) }
                    if mods.shift { ghosttyMods.insert(.shift) }
                    if mods.cmd { ghosttyMods.insert(.super) }
                }

                if let terminalKey = Self.terminalKey(named: key) {
                    view.sendTerminalKey(terminalKey, accumulatedMods: ghosttyMods)
                    return
                }

                guard key.count == 1, let character = key.first else {
                    throw GhostexException(code: .channelFailed, reason: "Unknown key: \(key)")
                }
                view.sendCharacterKey(character, mods: ghosttyMods)
            }
        }

        AsyncFunction("setKeyModifiers") { (sessionKey: String, mods: KeyModifiersRecord) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                var ghosttyMods: Ghostty.Input.Mods = []
                if mods.ctrl { ghosttyMods.insert(.ctrl) }
                if mods.alt { ghosttyMods.insert(.alt) }
                if mods.shift { ghosttyMods.insert(.shift) }
                if mods.cmd { ghosttyMods.insert(.super) }
                var lockedMods: Ghostty.Input.Mods = []
                if mods.ctrlLocked { lockedMods.insert(.ctrl) }
                if mods.altLocked { lockedMods.insert(.alt) }
                if mods.shiftLocked { lockedMods.insert(.shift) }
                view.setKeyModifiers(ghosttyMods, locked: lockedMods)
            }
        }

        // The command pad's Paste key: the terminal's own Paste, the one its edit menu runs, so
        // iOS's paste permission, the unsafe-paste question and the clean-up after a paste stay the same.
        AsyncFunction("pasteFromClipboard") { (sessionKey: String) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    // No terminal while its link is replaced: a paste of the clipboard's text is not sent either.
                    if UIPasteboard.general.hasStrings {
                        let (_, report) = self.notSent.admit(
                            GhostexTerminalUnsentKeys(item: .paste),
                            sessionKey: sessionKey,
                            linked: false
                        )
                        if let report { self.reportNotSent(report, sessionKey) }
                    }
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                view.paste(nil)
            }
        }

        AsyncFunction("focusTerminal") { (sessionKey: String) async -> Bool in
            await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view,
                      view.window != nil else {
                    // No view attached anywhere: nothing took the focus.
                    return false
                }
                return view.requestKeyboardFocus(for: .explicitUserRequest)
            }
        }

        AsyncFunction("blurTerminal") { (sessionKey: String) async in
            await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    return
                }
                view.dismissKeyboardForUser()
            }
        }

        // Whether something in the app holds a hardware keyboard's typing (`KeyboardInputHolder.held`): no software
        // keyboard need cover the app then, so React sees no keyboard frame and asks this before it hands the typing to
        // the active pane.
        AsyncFunction("keyboardInputHeld") { () async -> Bool in
            await MainActor.run { KeyboardInputHolder.held }
        }

        AsyncFunction("setFontSize") { (sessionKey: String, size: Double) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                let clamped = TerminalDefaults.clampedFontSize(size)
                entry.fontSize = clamped
                view.applyPresentationOverrides(TerminalPresentationOverrides(fontSize: clamped))
            }
        }

        AsyncFunction("getTerminalGrid") { (sessionKey: String) async throws -> [String: Any]? in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                guard let size = view.terminalSize(), size.columns > 0, size.rows > 0 else { return nil }
                return ["cols": Int(size.columns), "rows": Int(size.rows)]
            }
        }

        AsyncFunction("setTerminalGrid") { (sessionKey: String, cols: Int, rows: Int) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                if cols <= 0 || rows <= 0 {
                    entry.explicitGrid = nil
                    view.unpinGrid()
                } else {
                    entry.explicitGrid = (cols, rows)
                    view.pinGrid(cols: cols, rows: rows)
                }
            }
        }

        AsyncFunction("scrollToBottom") { (sessionKey: String) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                view.scrollToBottom()
            }
        }

        // MARK: Module-global terminal settings

        AsyncFunction("setTerminalSettings") { (settings: TerminalRuntimeSettingsRecord) async throws in
            guard let cursorStyle = TerminalRuntimeSettings.CursorStyle(rawValue: settings.cursorStyle) else {
                throw GhostexException(code: .channelFailed, reason: "Unknown cursor style: \(settings.cursorStyle)")
            }
            var colors = TerminalColors.unthemed
            if let record = settings.colors {
                guard let validated = TerminalColors.validated(
                    light: record.light,
                    background: record.background,
                    foreground: record.foreground,
                    cursor: record.cursor,
                    cursorText: record.cursorText,
                    selectionBackground: record.selectionBackground,
                    palette: record.palette
                ) else {
                    throw GhostexException(code: .channelFailed, reason: "Terminal colours must be #rrggbb with 0 or 16 palette entries")
                }
                colors = validated
            }
            await MainActor.run {
                let next = TerminalRuntimeSettings(
                    autoScroll: settings.autoScroll,
                    cursorStyle: cursorStyle,
                    cursorBlink: settings.cursorBlink,
                    openUrlsOnTap: settings.openUrlsOnTap,
                    colors: colors
                )
                Ghostty.App.runtimeSettings = next
                // Push the regenerated config (cursor, colours) to every live surface;
                // warm entries share the same views. Only the current settings stay cached.
                let registry = GhostexTerminalRegistry.shared
                registry.discardCachedSurfaceConfigs()
                for entry in registry.entries.values {
                    entry.view?.reapplySurfaceConfig()
                }
            }
        }

        AsyncFunction("refreshTerminalViewport") { (sessionKey: String) async throws in
            try await MainActor.run {
                guard let entry = GhostexTerminalRegistry.shared.entry(for: sessionKey),
                      let view = entry.view else {
                    throw GhostexException(code: .notConnected, reason: "No terminal for session \(sessionKey)")
                }
                guard entry.zmxBacked else { return }
                view.forceRefresh()
                // CDXC:Zmx 2026-09-25 WHY: the attach refresh asks zmx to repaint (its private ZMX_REFRESH OSC, consumed by the attach client) instead of typing a PageUp/PageDown nudge. Those keys reached the agent: in Claude's AskUserQuestion dialog PageDown moves the highlight to "Type something", so the chat's answer digit landed there as a custom answer ("1") and the question stayed open.
                guard let shellId = entry.shellId else { return }
                let connection = entry.connection
                let data = Data("\u{1b}]1337;ZMX_REFRESH\u{07}".utf8)
                Task {
                    try? await connection.write(data, to: shellId)
                }
            }
        }

        AsyncFunction("setKeepScreenOn") { (enabled: Bool) async in
            await MainActor.run {
                UIApplication.shared.isIdleTimerDisabled = enabled
            }
        }

        // The hosting window's bar layout now (with the observation's id), then `onBarLayoutChange`
        // whenever UIKit moves a region or the app moves to another window. Runs on the main queue,
        // where UIKit is.
        AsyncFunction("observeBarLayout") { [weak self] (sideExtent: Double, topExtent: Double) -> [String: Any] in
            MainActor.assumeIsolated {
                let observation = GhostexVerticalBar.observe(
                    sideExtent: CGFloat(sideExtent),
                    topExtent: CGFloat(topExtent)
                ) { layout in
                    self?.sendEvent("onBarLayoutChange", layout)
                }
                self?.barObservationID = observation.id
                return ["id": observation.id, "layout": observation.layout]
            }
        }.runOnQueue(.main)

        AsyncFunction("stopObservingBarLayout") { (id: Int) async in
            await MainActor.run { GhostexVerticalBar.stop(id: id) }
        }

        // The window-change notifications live while JS listens for bar layout changes.
        OnStartObserving("onBarLayoutChange") { [weak self] in
            self?.followBarWindows(true)
        }

        OnStopObserving("onBarLayoutChange") { [weak self] in
            self?.followBarWindows(false)
        }

        // A reload or teardown drops the module: the observation this instance started leaves the
        // window with it and its notifications end; a newer module's observation keeps running. Its open
        // share sheets end as interrupted and leave the screen, so none answers a JS side that is gone.
        OnDestroy { [weak self] in
            GhostexVoice.emitter = nil
            GhostexVoiceRecorder.emitter = nil
            GhostexSpeech.emitter = nil
            guard let self else { return }
            self.followBarWindows(false)
            self.networkObserver?.close()
            self.networkObserver = nil
            let captureObserver = self.screenCaptureObserver
            self.screenCaptureObserver = nil
            Task { @MainActor in captureObserver?.close() }
            let shareSheets = self.shareSheets
            Task { @MainActor in shareSheets.endAll() }
            guard let id = self.barObservationID else { return }
            Task { @MainActor in GhostexVerticalBar.stop(id: id) }
        }

        // Share into Ghostex (GhostexShareInbox.swift): what the share extension left in the App Group.
        AsyncFunction("takeSharedItems") { () -> [[String: String]] in
            GhostexShareInbox.take()
        }

        AsyncFunction("playAlertSound") { (kind: String) throws in
            // System sound IDs (AudioToolbox): 1057 is a short audible
            // SIM-toolkit beep for terminal bells; 1007 is the notification
            // chime for attention alerts. Fire-and-forget, safe to repeat.
            let soundID: SystemSoundID
            switch kind {
            case "bell": soundID = 1057
            case "attention": soundID = 1007
            default:
                throw GhostexException(code: .channelFailed, reason: "Unknown alert sound: \(kind)")
            }
            AudioServicesPlaySystemSound(soundID)
        }

        // Settings › Notifications' Agent finished and Agent needs you sounds: one of the bundled
        // `gxsound_*.caf` files (Sounds/, copied to the app bundle by the podspec), played as a system
        // sound like `playAlertSound`, so the mute switch and Focus still silence it. Each file's
        // sound id is made once and kept for the app's life.
        AsyncFunction("playSound") { [weak self] (name: String) throws in
            guard let self else { return }
            guard name.hasPrefix("gxsound_"),
                  let url = Bundle.main.url(forResource: name, withExtension: "caf") else {
                throw GhostexException(code: .channelFailed, reason: "Unknown sound: \(name)")
            }
            let soundID: SystemSoundID = try self.soundIDsLock.withLock {
                if let known = self.soundIDs[name] { return known }
                var created: SystemSoundID = 0
                let status = AudioServicesCreateSystemSoundID(url as CFURL, &created)
                guard status == kAudioServicesNoError else {
                    throw GhostexException(code: .channelFailed, reason: "Could not load the sound \(name) (\(status))")
                }
                self.soundIDs[name] = created
                return created
            }
            AudioServicesPlaySystemSound(soundID)
        }

        // MARK: Share sheet

        // Share… in the project file browser: the iOS share sheet for one file of the app's
        // temporary storage. Settles once the share is over (GhostexShareSheetEnd): resolves when the sheet has left
        // and its last activity reported no error, so the copy is deleted then and not before; rejects with
        // E_SHARE_FAILED when that activity failed, E_SHARE_UNAVAILABLE when no sheet could be shown, and
        // E_SHARE_INTERRUPTED when its presenter or this module (reload) ended it before it reported a result.
        AsyncFunction("shareFile") { [weak self] (fileUri: String, promise: Promise) in
            guard let file = URL(string: fileUri), file.isFileURL else {
                promise.reject(GhostexException(code: .shareUnavailable, reason: "Not a file on this phone: \(fileUri)"))
                return
            }
            guard let self, let presenter = self.appContext?.utilities?.currentViewController() else {
                promise.reject(GhostexException(code: .shareUnavailable, reason: "No screen to show the share sheet on"))
                return
            }
            MainActor.assumeIsolated {
                self.shareSheets.present(file: file, from: presenter) { outcome in
                    switch outcome {
                    case .closed:
                        promise.resolve(nil)
                    case let .activityFailed(error):
                        promise.reject(GhostexException(code: .shareFailed, reason: error.localizedDescription))
                    case .interrupted:
                        promise.reject(GhostexException(code: .shareInterrupted, reason: "The share sheet ended before it finished"))
                    case .unavailable:
                        promise.reject(GhostexException(code: .shareUnavailable, reason: "The share sheet could not be shown"))
                    }
                }
            }
        }.runOnQueue(.main)

        // The image viewer's Save (GhostexPhoneFiles.swift): the picture at a `file://` address of the app's temporary
        // storage into Photos. Rejects with E_PHOTOS_DENIED when the person did not allow adding to Photos and
        // E_SAVE_FAILED when Photos refused the file.
        // The media type is Android's (MediaStore); Photos reads it from the file.
        AsyncFunction("saveImageToPhotos") { (fileUri: String, _: String?) async throws in
            guard let file = URL(string: fileUri), file.isFileURL else {
                throw GhostexException(code: .saveFailed, reason: "Not a file on this phone: \(fileUri)")
            }
            try await GhostexPhoneFiles.saveImageToPhotos(file)
        }

        // A PDF handed to the phone (GhostexPhoneFiles.swift): Quick Look over the current screen. Resolves once it
        // has closed; rejects with E_PREVIEW_UNAVAILABLE when Quick Look cannot show the file or there is no screen.
        AsyncFunction("previewFile") { [weak self] (fileUri: String, promise: Promise) in
            guard let file = URL(string: fileUri), file.isFileURL else {
                promise.reject(GhostexException(code: .previewUnavailable, reason: "Not a file on this phone: \(fileUri)"))
                return
            }
            guard let self, let presenter = self.appContext?.utilities?.currentViewController() else {
                promise.reject(GhostexException(code: .previewUnavailable, reason: "No screen to show the file on"))
                return
            }
            MainActor.assumeIsolated {
                GhostexQuickLook.present(file: file, from: presenter) { shown in
                    if shown {
                        promise.resolve(nil)
                    } else {
                        promise.reject(GhostexException(code: .previewUnavailable, reason: "Quick Look cannot show this file"))
                    }
                }
            }
        }.runOnQueue(.main)

        // MARK: File upload

        AsyncFunction("uploadFile") { (machineId: String, localPath: String, remotePath: String) async throws in
            guard let connection = GhostexConnectionStore.shared.connection(for: machineId) else {
                throw GhostexException(code: .notConnected, reason: "No connection for machine \(machineId)")
            }

            let localURL = URL(fileURLWithPath: localPath)
            let data: Data
            do {
                data = try Data(contentsOf: localURL)
            } catch {
                throw GhostexException(code: .sftpFailed, reason: "Cannot read local file: \(localPath)")
            }

            do {
                try await connection.upload(data, to: remotePath, permissions: 0o600, strategy: .automatic)
            } catch {
                throw ghostexException(from: error)
            }
        }

        // MARK: Keys / known hosts

        AsyncFunction("generateSshKey") { (type: String, comment: String, passphrase: String?) async throws -> [String: Any] in
            guard let keyType = SSHKeyType(rawValue: type) else {
                throw GhostexException(code: .channelFailed, reason: "Unknown key type: \(type)")
            }
            // NOTE: passphrase-encrypted export is not supported (matches the
            // donor generator); the key is returned unencrypted.
            _ = passphrase

            do {
                let generated = try SSHKeyGenerator.generate(type: keyType, comment: comment)
                return [
                    "privateKey": String(decoding: generated.privateKey, as: UTF8.self),
                    "publicKey": generated.publicKey,
                    "fingerprint": generated.fingerprint,
                ]
            } catch {
                throw GhostexException(
                    code: .channelFailed,
                    reason: (error as? LocalizedError)?.errorDescription ?? "Key generation failed"
                )
            }
        }

        // Pairing v2 (GitHub #495): the phone's own P-256 device key (GhostexDeviceKey.swift).
        AsyncFunction("deviceKeyPublic") { () throws -> String in
            do {
                return try GhostexDeviceKey.publicKey()
            } catch {
                throw GhostexException(code: .channelFailed, reason: error.localizedDescription)
            }
        }

        AsyncFunction("deviceKeySign") { (payload: String) throws -> String in
            do {
                return try GhostexDeviceKey.sign(payload)
            } catch {
                throw GhostexException(code: .channelFailed, reason: error.localizedDescription)
            }
        }

        AsyncFunction("resetHostKey") { (host: String, port: Int) in
            KnownHostsManager.shared.remove(host: host, port: port)
        }

        // MARK: Voice (the manager voice agent and Grok dictation, GhostexVoice.swift)

        /// Asks for the microphone once; answers whether Ghostex may use it.
        AsyncFunction("microphonePermission") { (promise: Promise) in
            let session = AVAudioSession.sharedInstance()
            switch session.recordPermission {
            case .granted: promise.resolve(true)
            case .denied: promise.resolve(false)
            default: session.requestRecordPermission { granted in promise.resolve(granted) }
            }
        }

        AsyncFunction("voiceStart") { (options: VoiceStartOptionsRecord) -> String in
            GhostexVoice.start(GhostexVoice.Options(
                mode: options.mode == "dictation" ? "dictation" : "conversation",
                localPort: options.localPort,
                authToken: options.authToken,
                title: options.title.isEmpty ? "your computer" : options.title,
                provider: options.provider.flatMap { $0.isEmpty ? nil : $0 },
                language: options.language.flatMap { $0.isEmpty ? nil : $0 },
                focus: options.focus.flatMap { $0.isEmpty ? nil : $0 }
            ))
        }

        AsyncFunction("voiceSetFocus") { (session: String?) in
            GhostexVoice.setFocus(session.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 })
        }

        AsyncFunction("voiceUpdateLink") { (mode: String, localPort: Int, authToken: String) in
            GhostexVoice.updateLink(mode: mode, localPort: localPort, authToken: authToken)
        }

        AsyncFunction("voiceSetMuted") { (muted: Bool) in GhostexVoice.setMuted(muted) }
        AsyncFunction("voiceInterrupt") { GhostexVoice.interrupt() }
        AsyncFunction("voiceSendText") { (text: String) in GhostexVoice.sendText(text) }
        AsyncFunction("voiceSetTalking") { (talking: Bool) in GhostexVoice.setTalking(talking) }
        AsyncFunction("voiceCancelTalking") { GhostexVoice.cancelTalking() }
        AsyncFunction("voiceSetSpeed") { (speed: Double) in GhostexVoice.setSpeed(speed) }
        AsyncFunction("voiceSetVoice") { (voice: String) in GhostexVoice.setVoice(voice) }
        AsyncFunction("voiceSendControl") { (type: String) in GhostexVoice.sendControl(type) }
        AsyncFunction("voiceEnd") { (mode: String) in GhostexVoice.end(mode) }
        AsyncFunction("voiceCancel") { (mode: String) in GhostexVoice.cancel(mode) }

        AsyncFunction("voiceStatus") { () -> [String: Any]? in
            GhostexVoice.status().map(eventPayload)
        }

        // A call's waiting music and Settings › Voice's preview of it (GhostexVoiceAudio.swift). `path` is expo-asset's
        // `file://` URI of the bundled piece; `session` is the call it is for (nil: the preview's volume only).
        AsyncFunction("voiceSetWaitingMusic") { (enabled: Bool, volume: Double, path: String?, session: String?) in
            GhostexVoice.setWaitingMusic(
                enabled: enabled, volume: volume, path: path.flatMap(GhostexVoiceAudio.localFilePath), session: session
            )
        }

        AsyncFunction("voicePreviewWaitingMusic") { (path: String, volume: Double, seconds: Double) throws in
            do {
                guard let file = GhostexVoiceAudio.localFilePath(path) else { throw CocoaError(.fileNoSuchFile) }
                try GhostexWaitingMusicPreview.play(path: file, volume: Float(min(1, max(0, volume))), seconds: max(1, seconds))
            } catch {
                throw GhostexException(code: .channelFailed, reason: "Couldn't play the music: \(error.localizedDescription)")
            }
        }

        AsyncFunction("voiceStopWaitingMusicPreview") { GhostexWaitingMusicPreview.stop() }

        // Dictate's recordings (GhostexVoiceRecorder.swift): record to a file first, upload it after.
        AsyncFunction("dictationRecordStart") { () throws -> String in
            do {
                return try GhostexVoiceRecorder.start()
            } catch {
                throw GhostexException(code: .channelFailed, reason: "Couldn't start the microphone.")
            }
        }

        AsyncFunction("dictationRecordStop") { (dismissed: Bool) -> [String: Any]? in
            GhostexVoiceRecorder.stop(dismissed: dismissed)
        }

        AsyncFunction("dictationUnsent") { () -> [[String: Any]] in
            GhostexVoiceRecorder.unsent()
        }

        AsyncFunction("dictationReadPiece") { (path: String, offset: Double, length: Int) throws -> String in
            do {
                return try GhostexVoiceRecorder.readPiece(path: path, offset: Int64(offset), length: length)
            } catch {
                throw GhostexException(code: .channelFailed, reason: "Cannot read the recording: \(path)")
            }
        }

        AsyncFunction("dictationDismissLocal") { (path: String) in GhostexVoiceRecorder.dismiss(path: path) }
        AsyncFunction("dictationForget") { (path: String) in GhostexVoiceRecorder.forget(path: path) }

        // MARK: Speech (Read aloud, GhostexSpeech.swift)

        AsyncFunction("speechInit") { () -> Bool in GhostexSpeech.shared.initialize() }

        AsyncFunction("speechVoices") { () -> [String: Any] in
            eventPayload(GhostexSpeech.shared.voices())
        }

        AsyncFunction("speechSpeak") { (token: String, segments: [String], voice: String, rate: Double) in
            GhostexSpeech.shared.speak(token: token, segments: segments, voice: voice, rate: rate)
        }

        AsyncFunction("speechStop") { (token: String) in GhostexSpeech.shared.stop(token: token) }

        // Read aloud's Voice mode: Android's notification has no iOS counterpart (GhostexSpeech.swift).
        AsyncFunction("readAloudModeStart") { (_: ReadAloudModeRecord) -> Bool in true }
        AsyncFunction("readAloudModeUpdate") { (_: ReadAloudModeRecord) in }
        AsyncFunction("readAloudModeStop") {}

        AsyncFunction("readAloudModeEnded") { (title: String, text: String) in
            GhostexSpeech.shared.postEnded(title: title, text: text)
        }

        // MARK: View

        View(GhostexTerminalHostView.self) {
            ViewName("GhostexTerminalView")
            Events("onSingleTap", "onOpenUrl", "onCaretChange")

            Prop("sessionKey") { (view: GhostexTerminalHostView, sessionKey: String) in
                view.setSessionKey(sessionKey)
            }

            // Two panes on screen: the active pane's terminal draws its cursor filled, the other's hollow.
            Prop("paneFocus") { (view: GhostexTerminalHostView, paneFocus: Bool?) in
                view.setPaneFocus(paneFocus)
            }
        }

        // A chat message's text: its selection menu and the hold that opens its menu.
        View(GhostexSelectionMenuView.self) {
            Events("onSelectionAction", "onHold")
        }

        // Hardware keyboard Return / Cmd+Return in the chat box (Q5440).
        View(GhostexHardwareKeyView.self) {
            Events("onHardwareSend")

            Prop("enterSends") { (view: GhostexHardwareKeyView, enterSends: Bool) in
                view.enterSends = enterSends
            }
        }
    }

    // MARK: - Helpers

    private func hasTailscaleNetworkAddress() -> Bool {
        var firstAddress: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&firstAddress) == 0, let firstAddress else {
            return false
        }
        defer { freeifaddrs(firstAddress) }

        var currentAddress: UnsafeMutablePointer<ifaddrs>? = firstAddress
        while let interface = currentAddress {
            defer { currentAddress = interface.pointee.ifa_next }
            guard
                (interface.pointee.ifa_flags & UInt32(IFF_UP)) != 0,
                let address = interface.pointee.ifa_addr
            else {
                continue
            }

            let family = Int32(address.pointee.sa_family)
            guard family == AF_INET || family == AF_INET6 else {
                continue
            }

            let addressLength =
                family == AF_INET
                ? socklen_t(MemoryLayout<sockaddr_in>.size)
                : socklen_t(MemoryLayout<sockaddr_in6>.size)
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard
                getnameinfo(
                    address,
                    addressLength,
                    &host,
                    socklen_t(host.count),
                    nil,
                    0,
                    NI_NUMERICHOST
                ) == 0
            else {
                continue
            }

            let ipAddress = String(cString: host).lowercased()
            if ipAddress.hasPrefix("fd7a:115c:a1e0:") {
                return true
            }
            let octets = ipAddress.split(separator: ".").compactMap { UInt8($0) }
            if octets.count == 4, octets[0] == 100, (64...127).contains(octets[1]) {
                return true
            }
        }

        return false
    }

    /// Tells JavaScript about `sessionKey`'s sign: keys counted as not sent (never what was typed), or that it can go.
    @MainActor
    private func reportNotSent(_ report: GhostexTerminalNotSent.Report, _ sessionKey: String) {
        switch report {
        case .notSent(let unsent):
            sendEvent("onTerminalInputNotSent", unsent.payload(sessionKey: sessionKey))
        case .sent:
            sendEvent("onTerminalInputSent", ["sessionKey": sessionKey])
        }
    }

    private func sendTerminalState(
        _ sessionKey: String,
        state: String,
        error: String? = nil,
        errorCode: String? = nil
    ) {
        var payload: [String: Any] = [
            "sessionKey": sessionKey,
            "state": state,
        ]
        if let error {
            payload["error"] = error
        }
        if let errorCode {
            payload["errorCode"] = errorCode
        }
        sendEvent("onTerminalState", payload)
    }

    private func execResultRecord(_ result: SSHExecResult) -> [String: Any] {
        var record: [String: Any] = [
            "stdout": result.stdout,
            "stderr": result.stderr,
            "exitCode": result.exitCode,
        ]
        if let signal = result.exitSignal { record["exitSignal"] = signal }
        return record
    }

    private func sendConnectionState(
        _ machineId: String,
        state: String,
        error: String? = nil,
        errorCode: String? = nil
    ) {
        var payload: [String: Any] = [
            "machineId": machineId,
            "state": state,
        ]
        if let error {
            payload["error"] = error
        }
        if let errorCode {
            payload["errorCode"] = errorCode
        }
        sendEvent("onConnectionState", payload)
    }

    /// Map contract TerminalKey names to the ported TerminalKey enum.
    static func terminalKey(named name: String) -> TerminalKey? {
        switch name {
        case "escape": return .escape
        case "tab": return .tab
        case "enter": return .enter
        case "backspace": return .backspace
        case "delete": return .delete
        case "insert": return .insert
        case "home": return .home
        case "end": return .end
        case "pageUp": return .pageUp
        case "pageDown": return .pageDown
        case "up": return .arrowUp
        case "down": return .arrowDown
        case "left": return .arrowLeft
        case "right": return .arrowRight
        case "f1": return .f1
        case "f2": return .f2
        case "f3": return .f3
        case "f4": return .f4
        case "f5": return .f5
        case "f6": return .f6
        case "f7": return .f7
        case "f8": return .f8
        case "f9": return .f9
        case "f10": return .f10
        case "f11": return .f11
        case "f12": return .f12
        default: return nil
        }
    }
}

// MARK: - Keyboard input holder

/// Who holds a hardware keyboard's typing while no keyboard is on screen, for the pane controller's keyboard follow.
@MainActor
enum KeyboardInputHolder {
    /// Whether the app's first responder takes the typing: a terminal outside its edit-menu-only focus (a terminal
    /// always wants a keyboard, so with none on screen that is a hardware one), or any other text input (a field of a
    /// web page, a text view) while a hardware keyboard is connected (`GCKeyboard`). Such a responder can also be first
    /// responder without wanting a keyboard (a page tapped outside its fields); handing the focus on then would raise a
    /// software keyboard nobody asked for, so without a hardware keyboard the answer is no.
    static var held: Bool {
        found = nil
        // A nil-targeted action goes to the key window's first responder first.
        _ = UIApplication.shared.sendAction(
            #selector(UIResponder.ghostexReportFirstResponder(_:)), to: nil, from: nil, for: nil)
        guard let responder = found else { return false }
        found = nil
        if let terminal = responder as? GhosttyTerminalView { return terminal.holdsKeyboardInput }
        return responder is UIKeyInput && GCKeyboard.coalesced != nil
    }

    private static weak var found: UIResponder?

    fileprivate static func report(_ responder: UIResponder) {
        found = responder
    }
}

extension UIResponder {
    @objc fileprivate func ghostexReportFirstResponder(_ sender: Any?) {
        KeyboardInputHolder.report(self)
    }
}
