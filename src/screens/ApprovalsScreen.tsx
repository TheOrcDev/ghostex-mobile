/**
 * Approvals (GitHub #495): the requests waiting on a computer for its owner (an agent asking to
 * turn on Easy Connect, connect a computer, answer another session's prompt…). Approve signs the
 * request with this phone's approver key after Face ID / the fingerprint / the screen lock; Deny
 * needs no prompt. The list refreshes while the screen is open.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { useAnswerGuard } from '../chat/native/cards/AnswerGuard';
import { NoticeCard } from '../components/common/NoticeCard';
import { SetupButton } from '../components/onboarding/SetupPrimitives';
import PairingCode from '../components/security/PairingCode';
import { ApprovalsCopy } from '../copy';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { askerNames, shownPin, type ApprovalRequest } from '../security/approvalPayload';
import { approveRequest, denyRequest, listApprovals } from '../security/approvals';
import { hasApproverKey } from '../security/approverKey';
import { plainAsk } from '../security/plainAsk';
import { SETTINGS_PAGE_ORDER } from './settings/pages';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { useAppUpdateStore } from '../updates/appUpdateStore';

type Props = NativeStackScreenProps<RootStackParamList, 'Approvals'>;

const REFRESH_MS = 3_000;

/*
CDXC:RemotePairing 2026-11-16 DECISION:
User, on the Connect a Computer gaps page ("Fix all"): the desktop's approval card shows a pairing's three words as three big boxes, but this list showed them only inside gxserver's long sentence ("…the same three words: a · b · c. Approving lets…"). A pairing request's words are read out of that sentence and drawn as three boxes above it; any other request, or a sentence worded otherwise, shows as before.
*/
function pairingWords(detail: string | undefined): string[] | null {
  const match = detail?.match(/three words: ([^.]+)\./);
  if (!match) return null;
  const words = match[1]
    .split('·')
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  return words.length === 3 ? words : null;
}

export default function ApprovalsScreen({ navigation, route }: Props) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { machineId } = route.params;
  const machine = useMachinesStore((state) => state.machines.find((record) => record.id === machineId) ?? null);
  const computer = machine === null ? machineId : machineDisplayLabel(machine);
  const [requests, setRequests] = useState<ApprovalRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const maskInputs = useMemo(() => {
    const values: string[] = [];
    if (notice !== null && notice.length > 0) values.push(notice);
    for (const request of requests) {
      const ask = plainAsk(request, computer);
      values.push(ask?.question ?? request.summary);
      if (ask === null) values.push(askerNames(request));
      else if (ask.body !== null) values.push(ask.body);
      if (ask === null && request.detail) values.push(request.detail);
      if (ask?.check) values.push(ask.check);
    }
    return values;
  }, [computer, notice, requests]);
  const maskText = useWasmMaskedTexts(maskInputs);

  useLayoutEffect(() => {
    navigation.setOptions({ title: ApprovalsCopy.title(computer) });
  }, [navigation, computer]);

  const refresh = useCallback(async () => {
    if (machine === null) return;
    try {
      setRequests(await listApprovals(machine));
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [machine]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const decide = async (request: ApprovalRequest, approve: boolean, choice?: string) => {
    if (machine === null) return;
    setBusy(request.id);
    setNotice(null);
    try {
      if (approve) {
        await approveRequest(machine, request, () => setNotice(ApprovalsCopy.waitingForComputer(computer)), choice);
      } else {
        await denyRequest(machine, request.id);
      }
      setNotice(null);
    } catch (failure) {
      setNotice(`${approve ? ApprovalsCopy.notApproved : ApprovalsCopy.couldNotDeny}: ${(failure as Error).message}`);
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {!hasApproverKey() ? (
          <NoticeCard
            icon="download"
            title={ApprovalsCopy.updateAppTitle}
            detail={ApprovalsCopy.updateAppDetail}
            action={
              SETTINGS_PAGE_ORDER.includes('updates')
                ? {
                    label: ApprovalsCopy.checkForAppUpdates,
                    onPress: () => {
                      void useAppUpdateStore.getState().checkForUpdates();
                      navigation.navigate('SettingsPage', { page: 'updates' });
                    },
                  }
                : null
            }
          />
        ) : null}
        {notice !== null ? <Text style={styles.notice}>{maskText(notice)}</Text> : null}
        {error !== null ? (
          <NoticeCard
            tone="error"
            title={ApprovalsCopy.loadFailed}
            detail={error}
            action={{ label: ApprovalsCopy.tryAgain, onPress: () => void refresh() }}
          />
        ) : null}
        {requests.length === 0 && error === null ? (
          <NoticeCard
            icon="shield-check"
            title={ApprovalsCopy.emptyTitle}
            detail={ApprovalsCopy.emptyDetail}
            action={{ label: ApprovalsCopy.refresh, onPress: () => void refresh() }}
          />
        ) : null}
        {requests.map((request) => {
          // The question the computer's own card asks (`security/plainAsk.ts`); a request it
          // doesn't know keeps gxserver's sentence, who asked and its words.
          const ask = plainAsk(request, computer);
          const pin = ask?.pin ?? shownPin(request);
          const words = ask !== null ? ask.words : (pairingWords(request.detail) ?? []);
          return (
          <View key={request.id} style={styles.card}>
            <Text style={styles.summary}>{maskText(ask?.question ?? request.summary)}</Text>
            {ask === null ? (
              <Text style={styles.meta}>
                {ApprovalsCopy.askedBy(maskText(askerNames(request)))}
              </Text>
            ) : ask.body !== null ? (
              <Text style={styles.meta}>{maskText(ask.body)}</Text>
            ) : null}
            <PairingCode pin={pin} words={words} size="card" />
            {ask === null && request.detail ? <Text style={styles.meta}>{maskText(request.detail)}</Text> : null}
            {ask?.check ? <Text style={styles.meta}>{maskText(ask.check)}</Text> : null}
            <View style={styles.buttons}>
              <RequestAnswers
                request={request}
                busy={busy}
                onDecide={(approve, choice) => void decide(request, approve, choice)}
              />
            </View>
          </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Deny, then the request's own choices and Approve, as on the computer (the approval cards page). `busy`: the request
 * being answered, which locks all.
 */
function RequestAnswers({
  request,
  busy,
  onDecide,
}: {
  request: ApprovalRequest;
  busy: string | null;
  onDecide: (approve: boolean, choice?: string) => void;
}) {
  const choices = request.choices ?? [];
  const approveLabel = request.approveLabel ?? ApprovalsCopy.approve;
  const guard = useAnswerGuard(
    request.id,
    [ApprovalsCopy.deny, ...choices.flatMap((choice) => [choice.id, choice.label]), approveLabel],
    useIsFocused(),
  );
  return (
    <>
      <SetupButton
        small
        label={ApprovalsCopy.deny}
        disabled={busy !== null}
        onPress={guard.press(() => onDecide(false))}
      />
      {choices.map((choice) => (
        <SetupButton
          key={choice.id}
          small
          label={choice.label}
          disabled={busy !== null || !hasApproverKey()}
          onPress={guard.press(() => onDecide(true, choice.id))}
        />
      ))}
      <SetupButton
        small
        variant="primary"
        label={approveLabel}
        busy={busy === request.id}
        disabled={busy !== null || !hasApproverKey()}
        onPress={guard.press(() => onDecide(true))}
      />
    </>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: appearance.page },
    content: { padding: 16, gap: 12 },
    card: { borderRadius: 18, padding: 14, gap: 6, backgroundColor: appearance.panel },
    summary: { fontSize: 16, fontWeight: '600', color: appearance.foreground },
    meta: { fontSize: 13, color: appearance.muted },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
    notice: { fontSize: 14, color: appearance.foreground },
  });
