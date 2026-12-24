import React from 'react';
import { Alert, Platform } from 'react-native';
import { AppText, Button, Card, confirmAction, EmptyState, Loading, readlerThemes, Screen, useReadlerTheme } from '../readler-ui';

let mockScheme = 'light';
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  Pressable: 'Pressable', Text: 'Text', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  useColorScheme: () => mockScheme,
}));
jest.mock('expo-symbols', () => ({ SymbolView: 'SymbolView' }));

beforeEach(() => { mockScheme = 'light'; jest.clearAllMocks(); });

test('applies system theme colors to screen, cards and accessible headings', () => {
  mockScheme = 'dark';
  expect(useReadlerTheme()).toBe(readlerThemes.dark);
  expect(Screen({ children: 'content' }).props.style[1]).toEqual({ backgroundColor: readlerThemes.dark.background });
  expect(Card({ children: 'content' }).props.style[1]).toEqual({ backgroundColor: readlerThemes.dark.surface, borderColor: readlerThemes.dark.outlineVariant });
  const heading = AppText({ title: true, muted: true, children: 'Heading' });
  expect(heading.props.accessibilityRole).toBe('header');
  expect(heading.props.style[1]).toEqual({ color: readlerThemes.dark.onSurfaceVariant });
  expect(AppText({ accessibilityRole: 'link' }).props.accessibilityRole).toBe('link');
});

test.each([
  [{}, 'primary', 'primaryPressed', 'onPrimary'],
  [{ secondary: true }, 'primaryContainer', 'primaryContainer', 'onPrimaryContainer'],
  [{ danger: true }, 'danger', 'dangerPressed', 'onDanger'],
] as const)('styles button variants and communicates focus and pressed states', (variant, background, pressed, foreground) => {
  const onPress = jest.fn();
  const button = Button({ ...variant, onPress, children: 'Continue' });
  expect(button.props.accessibilityRole).toBe('button');
  expect(button.props.accessibilityState).toEqual({ busy: false, disabled: false });
  const styles = button.props.style({ pressed: true, focused: true });
  expect(styles[1]).toEqual({ backgroundColor: readlerThemes.light[background] });
  expect(styles[2]).toMatchObject({ backgroundColor: readlerThemes.light[pressed] });
  expect(styles[3]).toMatchObject({ outlineColor: readlerThemes.light.outline });
  expect(button.props.children[1].props.style[1]).toEqual({ color: readlerThemes.light[foreground] });
  button.props.onPress();
  expect(onPress).toHaveBeenCalledTimes(1);
});

test.each([{ disabled: true }, { loading: true }])('marks inactive buttons as disabled and suppresses pressed styling', (state) => {
  const button = Button({ ...state, onPress: jest.fn(), children: 'Save' });
  expect(button.props.disabled).toBe(true);
  expect(button.props.accessibilityState).toEqual({ disabled: true, busy: Boolean('loading' in state) });
  expect(button.props.style({ pressed: true, focused: false })[2]).toBe(false);
  expect(button.props.children[1].props.style[1]).toEqual({ color: readlerThemes.light.onDisabled });
});

test('exposes loading and empty states to users', () => {
  const loading = Loading();
  expect(loading.props.accessibilityRole).toBe('progressbar');
  expect(loading.props.accessibilityState).toEqual({ busy: true });
  const action = React.createElement('action');
  const empty = EmptyState({ title: 'Nothing here', body: 'Add a book', action });
  expect(empty.props.children[1].props.children).toBe('Nothing here');
  expect(empty.props.children[2].props.children).toBe('Add a book');
  expect(empty.props.children[3]).toBe(action);
});

test('requires confirmation before a destructive native action', () => {
  const action = jest.fn();
  confirmAction('Delete', 'Remove data?', 'Cancel', 'Delete', action, true);
  expect(action).not.toHaveBeenCalled();
  const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
  expect(buttons[0]).toMatchObject({ text: 'Cancel', style: 'cancel' });
  expect(buttons[1]).toMatchObject({ text: 'Delete', style: 'destructive' });
  buttons[1].onPress();
  expect(action).toHaveBeenCalledTimes(1);
});

test('only acts after browser confirmation', () => {
  const oldPlatform = Platform.OS;
  const oldWindow = global.window;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  const confirm = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  Object.defineProperty(global, 'window', { configurable: true, value: { confirm } });
  const action = jest.fn();
  try {
    confirmAction('Delete', 'Remove data?', 'Cancel', 'Delete', action);
    expect(action).not.toHaveBeenCalled();
    confirmAction('Delete', 'Remove data?', 'Cancel', 'Delete', action);
    expect(confirm).toHaveBeenCalledWith('Delete\n\nRemove data?');
    expect(action).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: oldPlatform });
    Object.defineProperty(global, 'window', { configurable: true, value: oldWindow });
  }
});
