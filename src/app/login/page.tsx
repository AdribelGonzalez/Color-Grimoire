'use client';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Flower } from '@/components/Flower';
import { Toggle } from '@/components/ui';

type Mode = 'code' | 'password';

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const done = () => { window.location.href = '/'; };

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await supabase().auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) setMsg(error.message.includes('Signups not allowed') ? 'That email isn’t invited yet. Ask the grimoire keeper for an invite.' : error.message);
    else setSent(true);
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await supabase().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setMsg(error.message); else done();
  }
  async function withPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setMsg(error.message); else done();
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="card w-full max-w-md">
        <div className="mb-4 flex items-center gap-3">
          <Flower hex="#cdbcff" size={64} face tilt="login" />
          <div>
            <p className="eyebrow">Welcome back</p>
            <h1 className="text-[2.6rem] uppercase">Color Grimoire</h1>
          </div>
        </div>
        <div className="mb-4 flex gap-1.5">
          {['#ff97b4', '#ffe2aa', '#8ee3e0', '#b0c571', '#f7c9a4'].map((c) => <Flower key={c} hex={c} size={30} tilt={c} />)}
        </div>
        <Toggle label="Sign-in method" value={mode} onChange={(m) => { setMode(m); setMsg(null); }} options={[['password', 'Password'], ['code', 'Email me a code']] as const} />

        {mode === 'code' && !sent && (
          <form onSubmit={sendCode} className="mt-4 grid gap-3">
            <label className="label"><span>Email</span>
              <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send my 6-digit code'}</button>
            <p className="sub">Codes work inside the home-screen app, no links to tap.</p>
          </form>
        )}
        {mode === 'code' && sent && (
          <form onSubmit={verify} className="mt-4 grid gap-3">
            <p className="note">Check {email} for a code.</p>
            <label className="label"><span>Code</span>
              <input className="input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={10} required value={code} onChange={(e) => setCode(e.target.value)} style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem', letterSpacing: '.3em' }} />
            </label>
            <button className="btn primary" disabled={busy}>{busy ? 'Opening…' : 'Open the grimoire'}</button>
            <button type="button" className="btn small ghost" onClick={() => { setSent(false); setCode(''); }}>Use a different email</button>
          </form>
        )}
        {mode === 'password' && (
          <form onSubmit={withPassword} className="mt-4 grid gap-3">
            <label className="label"><span>Email</span>
              <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="label"><span>Password</span>
              <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button className="btn primary" disabled={busy}>{busy ? 'Opening…' : 'Sign in'}</button>
            <p className="sub">Forgot it? Ask the grimoire keeper to reset it in Supabase, or change it later in More → Account.</p>
          </form>
        )}
        {msg && <p className="note mt-3" style={{ borderColor: 'var(--warn)' }}>{msg}</p>}
      </div>
    </main>
  );
}
