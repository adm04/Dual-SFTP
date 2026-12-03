import { describe, expect, it } from 'vitest';
import { parseTarget } from './target';

describe('parseTarget', () => {
  it('leaves plain hosts and IPs alone', () => {
    expect(parseTarget('files.example.com')).toEqual({ host: 'files.example.com' });
    expect(parseTarget(' 192.168.1.20 ')).toEqual({ host: '192.168.1.20' });
    expect(parseTarget('2001:db8::5')).toEqual({ host: '2001:db8::5' });
  });

  it('splits user@host and user@ip', () => {
    expect(parseTarget('demo@127.0.0.1')).toEqual({ host: '127.0.0.1', username: 'demo' });
    expect(parseTarget('deploy@files.example.com')).toEqual({ host: 'files.example.com', username: 'deploy' });
  });

  it('splits a port', () => {
    expect(parseTarget('demo@10.0.0.4:2222')).toEqual({ host: '10.0.0.4', username: 'demo', port: '2222' });
    expect(parseTarget('[2001:db8::5]:22')).toEqual({ host: '2001:db8::5', port: '22' });
    expect(parseTarget('root@[::1]')).toEqual({ host: '::1', username: 'root' });
  });

  it('accepts sftp:// and ssh:// URLs and drops the path', () => {
    expect(parseTarget('sftp://demo@host.example:2200/home/demo')).toEqual({
      host: 'host.example',
      username: 'demo',
      port: '2200',
    });
    expect(parseTarget('ssh://203.0.113.9')).toEqual({ host: '203.0.113.9' });
  });

  it('uses the last @ so logins that contain @ survive', () => {
    expect(parseTarget('me@corp.com@203.0.113.9')).toEqual({ host: '203.0.113.9', username: 'me@corp.com' });
  });
});
