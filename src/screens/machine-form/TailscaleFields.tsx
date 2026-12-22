/**
 * The Tailscale connection fields (`.field-name`, `.field-address`,
 * `.field-username`, `.field-password` in mobile-04-tailscale.html) and the
 * generic labelled `FormField` every other section of the form is built from.
 */

import { useAppearance } from '../../theme/useAppearance';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { MASK_DOTS, MASK_HOST, MASK_SHORT_DOTS, maskHost, maskUsername } from '../../broadcast/mask';
import { TailscaleFormCopy } from '../../copy/machines';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';

import { useFormStyles } from './styles';

export type FormFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  mono?: boolean;
  multiline?: boolean;
  secureTextEntry?: boolean;
  /**
   * When set (Broadcast mode on a saved sensitive field), shows this read-only masked text instead
   * of an editable input. Avoids `secureTextEntry` on non-password fields (which clears saved text
   * on first keystroke on iOS and triggers password managers).
   */
  broadcastHidden?: string;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoFocus?: boolean;
};

export function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  error,
  mono = false,
  multiline = false,
  secureTextEntry = false,
  broadcastHidden,
  keyboardType,
  autoCapitalize = 'none',
  autoFocus = false,
}: FormFieldProps) {
  const appearance = useAppearance();
  const formStyles = useFormStyles();
  return (
    <View style={formStyles.field}>
      {label.length > 0 ? <Text style={formStyles.fieldLabel}>{label}</Text> : null}
      {broadcastHidden !== undefined ? (
        <View style={[formStyles.input, { justifyContent: 'center' }]}>
          <Text
            numberOfLines={1}
            style={[
              { color: appearance.muted, fontSize: 15 },
              mono ? { fontFamily: formStyles.inputMono.fontFamily } : null,
            ]}
          >
            {broadcastHidden}
          </Text>
        </View>
      ) : (
        <TextInput
          keyboardAppearance={appearance.light ? 'light' : 'dark'}
          style={[
            formStyles.input,
            mono ? formStyles.inputMono : null,
            multiline ? formStyles.inputMultiline : null,
            error !== undefined ? formStyles.inputError : null,
          ]}
          placeholder={placeholder}
          placeholderTextColor={appearance.muted}
          value={value}
          onChangeText={onChangeText}
          multiline={multiline}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          spellCheck={false}
          autoFocus={autoFocus}
        />
      )}
      {error !== undefined ? (
        <Text style={formStyles.fieldError}>{error}</Text>
      ) : broadcastHidden !== undefined ? (
        <Text style={formStyles.fieldHint}>Hidden in Broadcast mode. Turn Broadcast mode off to view or edit.</Text>
      ) : hint !== undefined ? (
        <Text style={formStyles.fieldHint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function NameField({
  value,
  onChangeText,
  hint = true,
}: {
  value: string;
  onChangeText: (value: string) => void;
  hint?: boolean;
}) {
  return (
    <FormField
      label={TailscaleFormCopy.fields.name}
      value={value}
      onChangeText={onChangeText}
      placeholder={TailscaleFormCopy.fields.namePlaceholder}
      hint={hint ? TailscaleFormCopy.fields.nameHint : undefined}
      autoCapitalize="words"
    />
  );
}

export type TailscaleFieldsProps = {
  address: string;
  onAddressChange: (value: string) => void;
  addressError?: string;
  username: string;
  onUsernameChange: (value: string) => void;
  usernameError?: string;
  password: string;
  onPasswordChange: (value: string) => void;
  passwordError?: string;
  /** Editing a saved machine: a blank password keeps the stored one. */
  editing: boolean;
  /** Tailscale SSH is on, so the password is not used. */
  passwordDisabled?: boolean;
  /** Open with the keyboard on the password (Can't reach → Wrong password). */
  focusPassword?: boolean;
};

export default function TailscaleFields({
  address,
  onAddressChange,
  addressError,
  username,
  onUsernameChange,
  usernameError,
  password,
  onPasswordChange,
  passwordError,
  editing,
  passwordDisabled = false,
  focusPassword = false,
}: TailscaleFieldsProps) {
  const copy = TailscaleFormCopy.fields;
  const broadcastMode = useBroadcastMode();
  return (
    <>
      <FormField
        label={copy.address}
        value={address}
        onChangeText={onAddressChange}
        placeholder={copy.addressPlaceholder}
        hint={copy.addressHint}
        error={addressError}
        mono
        broadcastHidden={broadcastMode ? (maskHost(address) || MASK_HOST) : undefined}
        keyboardType="url"
      />
      <FormField
        label={copy.username}
        value={username}
        onChangeText={onUsernameChange}
        placeholder={copy.usernamePlaceholder}
        error={usernameError}
        mono
        broadcastHidden={broadcastMode ? (maskUsername(username) || MASK_SHORT_DOTS) : undefined}
      />
      {passwordDisabled ? null : (
        <FormField
          label={copy.password}
          value={password}
          onChangeText={onPasswordChange}
          placeholder={editing ? copy.passwordPlaceholderEdit : copy.passwordPlaceholder}
          hint={copy.passwordHint}
          error={passwordError}
          secureTextEntry
          autoFocus={focusPassword}
        />
      )}
    </>
  );
}

/** The bare Easy Connect pairing address, for the legacy "paste the address" add path. */
export function PairingAddressField({
  value,
  onChangeText,
  error,
}: {
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
}) {
  const broadcastMode = useBroadcastMode();
  return (
    <FormField
      label={TailscaleFormCopy.fields.pairingAddress}
      value={value}
      onChangeText={onChangeText}
      placeholder={TailscaleFormCopy.fields.pairingAddressPlaceholder}
      hint={TailscaleFormCopy.fields.pairingAddressHint}
      error={error}
      mono
      broadcastHidden={broadcastMode ? MASK_DOTS : undefined}
      multiline
    />
  );
}
