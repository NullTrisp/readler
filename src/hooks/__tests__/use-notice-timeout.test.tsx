import React, { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { useNoticeTimeout } from '../use-notice-timeout';

function NoticeProbe() {
  const [notice, setNotice] = useState<{ message: string; loading: boolean } | null>({ message: 'working', loading: true });
  useNoticeTimeout(notice, setNotice);
  return <Text>{notice?.message ?? 'dismissed'}</Text>;
}

it('keeps a loading notice visible past the normal dismissal timeout', async () => {
  jest.useFakeTimers();
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => { renderer = create(<NoticeProbe />); });
    await act(async () => { jest.advanceTimersByTime(20_000); });
    expect(renderer?.root.findByType(Text).props.children).toBe('working');
  } finally {
    if (renderer) await act(async () => renderer?.unmount());
    jest.useRealTimers();
  }
});
