'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';

function resetWhenHidden(form: HTMLFormElement | null) {
  return () => form?.reset();
}

export function SignInForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !input.current) return;
    const key = input.current.value;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        window.location.replace('/workspace');
        return;
      }
      setError(
        response.status === 401
          ? '访问口令不正确，请重试。'
          : response.status === 429
            ? '尝试次数较多，请稍后再试。'
            : '暂时无法登录，请稍后重试。',
      );
      input.current?.select();
    } catch {
      setError('无法确认登录，请检查连接后重试。');
    }
    setBusy(false);
  }
  return (
    <form ref={resetWhenHidden} onSubmit={login} method="post" aria-busy={busy}>
      <FieldGroup>
        <Field data-invalid={!!error}>
          <FieldLabel htmlFor="access-key">访问口令</FieldLabel>
          <InputGroup className="h-12 px-2">
            <InputGroupInput
              className="h-full"
              id="access-key"
              name="access-key"
              ref={input}
              autoComplete="current-password"
              type="password"
              required
              maxLength={1024}
              placeholder="输入访问口令"
              aria-invalid={!!error}
              aria-describedby={error ? 'access-error' : undefined}
              onChange={() => setError('')}
              readOnly={busy}
            />
            <InputGroupAddon>
              <KeyRound />
            </InputGroupAddon>
          </InputGroup>
          {error && <FieldError id="access-error">{error}</FieldError>}
        </Field>
        <Button type="submit" size="action" disabled={busy}>
          {busy ? '正在登录…' : '登录'}
          <ArrowRight data-icon="inline-end" />
        </Button>
      </FieldGroup>
    </form>
  );
}
