/**
 * The sheet that sets up Hex on a computer: what Hex is and Install, the downloads with their progress, and a state
 * for everything that can go wrong. The computer does the work (`voice/hexSetup.ts`); the microphone is this phone's
 * own, so the desktop dialog's microphone and Try it now steps are not here.
 *
 * CDXC:Dictate 2026-12-24 DECISION: User (Q2459 "Build it", Q2460 "Install is enough"): Install Hex on the phone opens the same steps as the desktop's dialog for the computer picked there and does everything, with nothing to do in Hex or in Settings. SEE-ALSO: the desktop's apps/desktop/src/app/window/hex_setup_modal.rs.
 */

import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { machineNameById } from '../../machines/store';
import { GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { endHexSetup, hideHexSetup, startHexSetup, useHexSetupStore } from '../../voice/hexSetup';
import {
  hexSetupStep,
  hexSetupWords,
  megabytes,
  type HexSetupDownload,
  type HexSetupPart,
  type HexSetupView,
} from '../../voice/hexSetupModel';
import { MicrophoneGlyph } from '../../voice/VoiceButton';
import { HostedDialogSheet } from '../common/dialog/AlertHost';
import { DialogButton, DialogButtons, DialogMessage, DialogTitle } from '../common/dialog/DialogParts';
import { DownloadGlyph, LockGlyph } from '../onboarding/SetupIcons';
import { CircleCheckGlyph } from '../sessions/icons';

export function HexSetupSheet() {
  const { machine, visible, view, error } = useHexSetupStore();
  const computer = machine === null ? 'your computer' : machineNameById(machine.id);
  const words =
    error !== null || view === null
      ? { title: `Couldn't set up Hex on ${computer}`, text: error ?? 'It gave no answer. Try again.' }
      : hexSetupWords(view, computer);
  return (
    <HostedDialogSheet visible={visible} onDismiss={hideHexSetup} accessibilityLabel={words.title}>
      <DialogTitle>{words.title}</DialogTitle>
      <DialogMessage>{words.text}</DialogMessage>
      {error !== null || view === null ? (
        <DialogButtons>
          <DialogButton label="Try again" kind="primary" onPress={() => startHexSetup()} />
          <DialogButton label="Close" kind="neutral" onPress={hideHexSetup} />
        </DialogButtons>
      ) : (
        <Step view={view} computer={computer} />
      )}
    </HostedDialogSheet>
  );
}

function Step({ view, computer }: { view: HexSetupView; computer: string }) {
  const styles = useStyles();
  switch (hexSetupStep(view)) {
    case 'intro':
      return (
        <>
          <View style={styles.rows}>
            <Fact
              icon="lock"
              title={`Your voice stays on ${computer}`}
              detail="It works without internet once it's set up."
            />
            <Fact
              icon="download"
              title={`Downloads ${Math.round(megabytes(view.app.totalBytes + view.model.totalBytes) / 10) * 10} MB, once`}
              detail="Usually 1 to 3 minutes. You can keep working."
            />
            <Fact
              icon="microphone"
              title="Nothing to install on the phone"
              detail={`This phone records and ${computer} transcribes.`}
            />
          </View>
          <DialogButtons>
            <DialogButton label="Install" kind="primary" onPress={() => startHexSetup()} />
            <DialogButton label="Not now" kind="neutral" onPress={hideHexSetup} />
          </DialogButtons>
        </>
      );
    case 'working':
      return (
        <>
          <Progress view={view} />
          <DialogButtons>
            <DialogButton label="Hide" kind="primary" onPress={hideHexSetup} />
            <DialogButton label="Cancel" kind="neutral" onPress={() => endHexSetup('setupCancel')} />
          </DialogButtons>
        </>
      );
    case 'offline':
      return (
        <>
          <Progress view={view} resting />
          <DialogButtons>
            <DialogButton label="Try again" kind="primary" onPress={() => startHexSetup()} />
            <DialogButton label="Cancel" kind="neutral" onPress={() => endHexSetup('setupCancel')} />
          </DialogButtons>
        </>
      );
    case 'unfinished':
      return (
        <>
          <Progress view={view} resting />
          <DialogButtons>
            <DialogButton label="Continue" kind="primary" onPress={() => startHexSetup()} />
            {view.saved ? (
              <DialogButton label="Remove what's saved" kind="neutral" onPress={() => endHexSetup('setupForget')} />
            ) : (
              <DialogButton label="Not now" kind="neutral" onPress={hideHexSetup} />
            )}
          </DialogButtons>
        </>
      );
    case 'ready':
      return (
        <DialogButtons>
          <DialogButton label="Done" kind="primary" onPress={hideHexSetup} />
        </DialogButtons>
      );
    case 'failed':
      return <Failed view={view} />;
  }
}

function Failed({ view }: { view: HexSetupView }) {
  const [details, setDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1_500);
    return () => clearTimeout(timer);
  }, [copied]);
  const failure = view.failure;
  // The exact reason can name folders and accounts.
  const reason = useWasmMaskedText(failure?.detail ?? '');
  if (failure === null)
    return (
      <DialogButtons>
        <DialogButton label="Close" kind="neutral" onPress={hideHexSetup} />
      </DialogButtons>
    );
  if (failure.command !== null) {
    const command = failure.command;
    return (
      <>
        <DialogMessage selectable>{command}</DialogMessage>
        <DialogButtons>
          <DialogButton label="Try again" kind="primary" onPress={() => startHexSetup()} />
          <DialogButton
            label={copied ? 'Copied' : 'Copy command'}
            kind="neutral"
            onPress={() => void Clipboard.setStringAsync(command).then(() => setCopied(true))}
          />
        </DialogButtons>
      </>
    );
  }
  if (failure.code === 'missingParts')
    return (
      <DialogButtons>
        <DialogButton
          label={failure.parts.length > 1 ? 'Add them' : 'Add it'}
          kind="primary"
          onPress={() => startHexSetup(true)}
        />
        <DialogButton label="Cancel" kind="neutral" onPress={hideHexSetup} />
      </DialogButtons>
    );
  return (
    <>
      {details && failure.detail !== null ? <DialogMessage selectable>{reason}</DialogMessage> : null}
      <DialogButtons>
        <DialogButton label="Try again" kind="primary" onPress={() => startHexSetup()} />
        {failure.detail !== null ? (
          <DialogButton
            label={details ? 'Hide details' : 'Details'}
            kind="neutral"
            onPress={() => setDetails((shown) => !shown)}
          />
        ) : null}
        <DialogButton label="Close" kind="neutral" onPress={hideHexSetup} />
      </DialogButtons>
    </>
  );
}

const FACT_ICONS = { lock: LockGlyph, download: DownloadGlyph, microphone: MicrophoneGlyph };

function Fact({ icon, title, detail }: { icon: keyof typeof FACT_ICONS; title: string; detail: string }) {
  const appearance = useAppearance();
  const styles = useStyles();
  const Icon = FACT_ICONS[icon];
  return (
    <View style={styles.fact}>
      <View style={styles.factIcon}>
        <Icon size={18} color={appearance.muted} />
      </View>
      <View style={styles.grow}>
        <Text style={styles.label}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </View>
  );
}

function Progress({ view, resting = false }: { view: HexSetupView; resting?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.rows}>
      <ProgressRow label="Hex" state={view.app.state} download={view.app} resting={resting} />
      {resting ? null : (
        <ProgressRow
          label={view.check.state === 'done' ? "Signed by Hex's maker" : "Check that it's the official one"}
          state={view.check.state}
        />
      )}
      <ProgressRow label="Speech model" state={view.model.state} download={view.model} resting={resting} />
    </View>
  );
}

function ProgressRow({
  label,
  state,
  download,
  resting = false,
}: {
  label: string;
  state: HexSetupPart;
  download?: HexSetupDownload;
  /** A stopped or offline setup has nothing turning. */
  resting?: boolean;
}) {
  const appearance = useAppearance();
  const styles = useStyles();
  const under = state !== 'done' && download !== undefined && download.bytes > 0;
  const size =
    download === undefined
      ? null
      : under
        ? `${megabytes(download.bytes)} of ${megabytes(download.totalBytes)} MB`
        : `${megabytes(download.totalBytes)} MB`;
  return (
    <View>
      <View style={styles.progress}>
        <View style={styles.progressIcon}>
          {state === 'done' ? (
            <CircleCheckGlyph size={18} color={appearance.foreground} />
          ) : state === 'running' && !resting ? (
            <ActivityIndicator size="small" color={appearance.foreground} />
          ) : (
            <View style={styles.waiting} />
          )}
        </View>
        <Text style={[styles.label, styles.grow, state === 'waiting' && styles.muted]}>{label}</Text>
        {size !== null ? <Text style={styles.detail}>{size}</Text> : null}
      </View>
      {under ? (
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              { width: `${Math.min(100, (download.bytes * 100) / Math.max(1, download.totalBytes))}%` },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

function useStyles() {
  const appearance = useAppearance();
  return useMemo(() => createStyles(appearance), [appearance]);
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    rows: { gap: 14, marginTop: 18 },
    grow: { flex: 1, minWidth: 0 },
    fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    factIcon: { paddingTop: 1 },
    label: { color: appearance.foreground, fontSize: 15, lineHeight: 20, fontWeight: '500' },
    detail: { color: appearance.muted, fontSize: 12.5, lineHeight: 17, fontVariant: ['tabular-nums'] },
    muted: { color: appearance.muted },
    progress: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    progressIcon: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
    waiting: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: appearance.control },
    track: {
      height: 4,
      borderRadius: GhostexRadii.control,
      marginTop: 8,
      marginLeft: 32,
      overflow: 'hidden',
      backgroundColor: appearance.neutralFill,
    },
    fill: { height: 4, borderRadius: GhostexRadii.control, backgroundColor: appearance.foreground },
  });
