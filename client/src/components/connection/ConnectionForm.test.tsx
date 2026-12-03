import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionForm } from './ConnectionForm';

vi.mock('@/contexts/SessionContext', () => ({
  useSession: () => ({
    connect: vi.fn(),
    test: vi.fn(),
    link: 'online',
    statuses: { A: { state: 'idle' }, B: { state: 'idle' } },
  }),
}));

describe('ConnectionForm host field', () => {
  it('keeps user@host as typed and autofills username and port', () => {
    render(<ConnectionForm side="A" />);
    const host = screen.getByLabelText('Host') as HTMLInputElement;
    const user = screen.getByLabelText('Username') as HTMLInputElement;
    const port = screen.getByLabelText('Port') as HTMLInputElement;

    for (const value of ['u', 'user', 'user@', 'user@2', 'user@203.0.11.12']) {
      fireEvent.change(host, { target: { value } });
      expect(host.value).toBe(value);
    }
    expect(user.value).toBe('user');
    expect(port.value).toBe('22');

    fireEvent.change(host, { target: { value: 'user@203.0.11.12:2222' } });
    expect(port.value).toBe('2222');

    // The autofilled username stays editable.
    fireEvent.change(user, { target: { value: 'admin' } });
    expect(user.value).toBe('admin');
  });
});
