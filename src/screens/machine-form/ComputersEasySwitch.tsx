/**
 * Fall back to Easy Connect between the person's computers: one switch for all of them, on Your computers and in the
 * question before two are connected. Not `EasyConnectFallbackSwitch`, which is about this phone and one computer.
 *
 * CDXC:RemotePairing 2026-12-26 DECISION:
 * User (W928, "Yes, with a switch"): "let people turn it off when connecting (call it fall back to easy pass with i
 * icon explaining what is easy connect)". "Easy pass" is Easy Connect. On the phone the i opens on a tap: a sheet on
 * Your computers, the sentence under the switch in a question, which is a sheet already.
 * SEE-ALSO: apps/desktop/src/app/window/easy_fallback.rs in the Ghostex repo.
 */

import { useState } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppSwitch } from '../../components/common/AppSwitch';
import { SwitchRow } from '../../components/common/SwitchRow';
import { MeshCopy } from '../../copy/mesh';
import { useRowHelp } from '../settings/rowHelp';
import { useFormStyles } from './styles';

export function ComputersEasySwitch({
  value,
  onValueChange,
  disabled = false,
  inQuestion = false,
  style,
}: {
  value: boolean;
  onValueChange: (on: boolean) => void;
  disabled?: boolean;
  /** Drawn in a question's sheet. */
  inQuestion?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const formStyles = useFormStyles();
  const [told, setTold] = useState(false);
  const help = useRowHelp(MeshCopy.easy, inQuestion ? () => setTold(!told) : [MeshCopy.easyInfo, MeshCopy.easyInfoMore]);
  return (
    <>
      <SwitchRow
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        label={MeshCopy.easy}
        accessibilityActions={help.action ? [{ name: 'help', label: help.action.label }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'help') help.action?.run();
        }}
        style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}
      >
        <View style={formStyles.rowMain}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={[formStyles.rowLabel, { flexShrink: 1 }]}>{MeshCopy.easy}</Text>
            {help.button}
          </View>
          {value ? null : <Text style={formStyles.rowDetail}>{MeshCopy.easyIsOff}</Text>}
        </View>
        <AppSwitch value={value} onValueChange={onValueChange} disabled={disabled} />
      </SwitchRow>
      {inQuestion && told ? (
        <Text accessibilityLiveRegion="polite" style={[formStyles.rowDetail, { marginTop: 8 }]}>
          {`${MeshCopy.easyInfo}\n\n${MeshCopy.easyInfoMore}`}
        </Text>
      ) : null}
      {help.sheet}
    </>
  );
}
