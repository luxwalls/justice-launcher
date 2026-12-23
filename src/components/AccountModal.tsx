import { useCallback, useEffect, useRef, useState } from 'react';
import {
  elybyLogin,
  getAccounts,
  guestLogin,
  isTauri,
  microsoftPollLogin,
  microsoftStartLogin,
  openUrl,
  setActiveAccount,
} from '../lib/api';
import {
  ACCOUNT_TYPE_LABEL,
  ACCOUNT_TYPE_SHORT,
  type AccountStore,
  type AccountType,
  type DeviceCodeInfo,
} from '../lib/types';
import { Icon, type IconName } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  accounts: AccountStore;
  /** Called after a sign-in or switch so the app can refresh its state. */
  onChanged: (store: AccountStore) => void;
}

const TABS: { id: AccountType; label: string; short: string; icon: IconName; hint: string }[] = [
  {
    id: 'microsoft',
    label: 'Microsoft',
    short: 'Premium',
    icon: 'shield',
    hint: 'Official Minecraft account. Sign in with a short code in your browser.',
  },
  {
    id: 'elyby',
    label: 'Ely.by',
    short: 'Free',
    icon: 'globe',
    hint: 'Free Minecraft account from ely.by. Sign in with your email or nickname and password.',
  },
  {
    id: 'guest',
    label: 'Guest',
    short: 'Offline',
    icon: 'user',
    hint: 'No password. Pick a name and play offline or on offline servers.',
  },
];

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function AccountModal({ open, onClose, accounts, onChanged }: Props) {
  const [tab, setTab] = useState<AccountType>('microsoft');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [switchBusy, setSwitchBusy] = useState('');

  // Microsoft device code state
  const [code, setCode] = useState<DeviceCodeInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const pollRef = useRef<number | null>(null);
  const sessionRef = useRef(0);

  // Ely.by form state
  const [elyUser, setElyUser] = useState('');
  const [elyPass, setElyPass] = useState('');
  const [elyCode, setElyCode] = useState('');
  const [elyNeeds2fa, setElyNeeds2fa] = useState(false);

  // Guest form state
  const [guestName, setGuestName] = useState('');

  const stopPoll = useCallback(() => {
    sessionRef.current += 1;
    if (pollRef.current !== null) {
      window.clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const resetMessages = () => {
    setError('');
    setInfo('');
    setCopied(false);
  };

  // Stop waiting when the modal closes or the tab changes.
  useEffect(() => {
    if (open) return;
    stopPoll();
    setCode(null);
    setBusy(false);
    setElyPass('');
    setElyCode('');
    setElyNeeds2fa(false);
    setError('');
    setInfo('');
    setCopied(false);
  }, [open, stopPoll]);

  useEffect(() => stopPoll, [stopPoll]);

  const finish = async (name: string) => {
    const store = await getAccounts();
    onChanged(store);
    setInfo(`Signed in as ${name}.`);
    window.setTimeout(() => {
      onChanged(store);
      onClose();
    }, 450);
  };

  const pickTab = (id: AccountType) => {
    if (id === tab) return;
    stopPoll();
    setCode(null);
    setBusy(false);
    resetMessages();
    setTab(id);
  };

  /* ---------------- Microsoft ---------------- */

  const pollLoop = (deviceCode: string, firstInterval: number) => {
    const session = ++sessionRef.current;
    let interval = Math.max(1, firstInterval);
    const tick = async () => {
      if (session !== sessionRef.current) return;
      try {
        const res = await microsoftPollLogin(deviceCode);
        if (session !== sessionRef.current) return;
        if (res.status === 'done' && res.account) {
          setCode(null);
          setBusy(false);
          await finish(res.account.name);
          return;
        }
        if (res.status === 'slow_down') interval = Math.max(1, res.interval ?? interval + 5);
        pollRef.current = window.setTimeout(tick, interval * 1000);
      } catch (e) {
        if (session !== sessionRef.current) return;
        setError(msg(e));
        setCode(null);
        setBusy(false);
      }
    };
    pollRef.current = window.setTimeout(tick, interval * 1000);
  };

  const startMicrosoft = async () => {
    resetMessages();
    setBusy(true);
    try {
      const infoCode = await microsoftStartLogin();
      setCode(infoCode);
      setInfo('Enter this code at microsoft.com/link to finish sign-in.');
      // In the desktop app open the real sign-in page in the browser. Leave the
      // current tab alone in browser preview mode (the code is a demo).
      if (isTauri) void openUrl(infoCode.verificationUri).catch(() => undefined);
      pollLoop(infoCode.deviceCode, infoCode.interval);
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  };

  const cancelMicrosoft = () => {
    stopPoll();
    setCode(null);
    setBusy(false);
    setInfo('');
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.userCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  /* ---------------- Ely.by ---------------- */

  const submitEly = async () => {
    resetMessages();
    setBusy(true);
    try {
      const res = await elybyLogin(elyUser.trim(), elyPass, elyCode.trim() || undefined);
      if (res.needsTwoFactor) {
        setElyNeeds2fa(true);
        setElyCode('');
        setInfo(res.message ?? 'Enter your two-factor code.');
        setBusy(false);
        return;
      }
      if (res.account) {
        setBusy(false);
        await finish(res.account.name);
      }
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  };

  /* ---------------- Guest ---------------- */

  const submitGuest = async () => {
    resetMessages();
    setBusy(true);
    try {
      const account = await guestLogin(guestName);
      setBusy(false);
      await finish(account.name);
    } catch (e) {
      setError(msg(e));
      setBusy(false);
    }
  };

  /* ---------------- Saved accounts ---------------- */

  const switchTo = async (id: string) => {
    if (id === accounts.activeId) return;
    setSwitchBusy(id);
    resetMessages();
    try {
      const next = await setActiveAccount(id);
      onChanged(next);
      setInfo('Account switched.');
      window.setTimeout(onClose, 350);
    } catch (e) {
      setError(msg(e));
    } finally {
      setSwitchBusy('');
    }
  };

  if (!open) return null;

  const tabMeta = TABS.find((t) => t.id === tab) ?? TABS[0];
  const saved = accounts.accounts;

  return (
    <div
      className="modal-ov"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="cm-box acct-box">
        <div className="cm-hdr">
          <div>
            <div className="cm-title">Account</div>
            <div className="cm-subtitle">
              Sign in with Microsoft, Ely.by or a guest name. Used for every instance you launch.
            </div>
          </div>
          <button className="cm-close" onClick={onClose} title="Close">
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="cm-body">
          {/* Current account */}
          <div className="acct-now">
            {accounts.activeId && saved.find((a) => a.id === accounts.activeId) ? (
              (() => {
                const cur = saved.find((a) => a.id === accounts.activeId)!;
                return (
                  <>
                    <span className="acct-now-av">{(cur.name[0] ?? 'P').toUpperCase()}</span>
                    <div className="acct-now-text">
                      <b>{cur.name}</b>
                      <span>Playing as {ACCOUNT_TYPE_LABEL[cur.type]}</span>
                    </div>
                    <span className={`ap-badge ${cur.type}`}>{ACCOUNT_TYPE_SHORT[cur.type]}</span>
                  </>
                );
              })()
            ) : (
              <>
                <span className="acct-now-av ghost">
                  <Icon name="user" size={16} />
                </span>
                <div className="acct-now-text">
                  <b>No account signed in</b>
                  <span>Instances start as an offline profile until you sign in.</span>
                </div>
              </>
            )}
          </div>

          {/* Sign-in type tabs */}
          <div className="acct-tabs">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`cm-ltab ${tab === t.id ? 'active' : ''}`}
                onClick={() => pickTab(t.id)}
              >
                <Icon name={t.icon} size={15} />
                <span>
                  {t.label}
                  <small> · {t.short}</small>
                </span>
              </button>
            ))}
          </div>

          <div className="acct-pane">
            <div className="acct-lead">
              <Icon name={tabMeta.icon} size={16} />
              <span>{tabMeta.hint}</span>
            </div>

            {!isTauri && (
              <div className="cm-notice amber">
                Browser preview mode: this is a demo sign-in. The desktop app uses the real
                Microsoft and Ely.by services.
              </div>
            )}

            {tab === 'microsoft' && (
              <div className="acct-form">
                {!code ? (
                  <>
                    <ol className="acct-steps">
                      <li>Press the button below. A code appears here.</li>
                      <li>Open microsoft.com/link and type the code.</li>
                      <li>Sign in with the Microsoft account that owns Minecraft: Java Edition.</li>
                    </ol>
                    <button
                      className="btn primary lg acct-mainbtn"
                      onClick={startMicrosoft}
                      disabled={busy}
                    >
                      {busy ? <span className="spinner" /> : <Icon name="shield" size={16} />}
                      {busy ? 'Starting sign-in…' : 'Sign in with Microsoft'}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="acct-codebox">
                      <span className="acct-code-lbl">Your code</span>
                      <span className="acct-code">{code.userCode}</span>
                    </div>
                    <div className="acct-linkrow">
                      <span>1. Open the page</span>
                      <button
                        className="btn"
                        onClick={() => void openUrl(code.verificationUri).catch(() => undefined)}
                      >
                        <Icon name="globe" size={14} />
                        {code.verificationUri.replace(/^https?:\/\//, '')}
                      </button>
                    </div>
                    <div className="acct-linkrow">
                      <span>2. Enter this code</span>
                      <button className="btn primary" onClick={copyCode}>
                        <Icon name={copied ? 'check' : 'layers'} size={14} />
                        {copied ? 'Copied' : 'Copy code'}
                      </button>
                    </div>
                    <div className="acct-wait">
                      <span className="spinner sm" />
                      Waiting for you to finish in the browser…
                    </div>
                    <button className="link-btn" onClick={cancelMicrosoft}>
                      Cancel sign-in
                    </button>
                  </>
                )}
              </div>
            )}

            {tab === 'elyby' && (
              <div className="acct-form">
                <div className="cm-field">
                  <label className="cm-label" htmlFor="acct-ely-user">
                    Email or nickname
                  </label>
                  <input
                    id="acct-ely-user"
                    className="cm-input"
                    value={elyUser}
                    onChange={(e) => setElyUser(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="username"
                  />
                </div>
                <div className="cm-field">
                  <label className="cm-label" htmlFor="acct-ely-pass">
                    Password
                  </label>
                  <input
                    id="acct-ely-pass"
                    className="cm-input"
                    type="password"
                    value={elyPass}
                    onChange={(e) => setElyPass(e.target.value)}
                    placeholder="Your Ely.by password"
                    autoComplete="current-password"
                    onKeyDown={(e) => e.key === 'Enter' && !busy && void submitEly()}
                  />
                </div>
                {elyNeeds2fa && (
                  <div className="cm-field">
                    <label className="cm-label" htmlFor="acct-ely-2fa">
                      Two-factor code
                    </label>
                    <input
                      id="acct-ely-2fa"
                      className="cm-input"
                      value={elyCode}
                      onChange={(e) => setElyCode(e.target.value)}
                      placeholder="6-digit code"
                      inputMode="numeric"
                      maxLength={8}
                      onKeyDown={(e) => e.key === 'Enter' && !busy && void submitEly()}
                    />
                  </div>
                )}
                <div className="acct-actions">
                  <button
                    className="btn primary lg acct-mainbtn"
                    onClick={submitEly}
                    disabled={busy || !elyUser.trim() || !elyPass}
                  >
                    {busy ? <span className="spinner" /> : <Icon name="globe" size={16} />}
                    {busy ? 'Signing in…' : elyNeeds2fa ? 'Confirm code' : 'Sign in with Ely.by'}
                  </button>
                  <button
                    className="btn ghost"
                    onClick={() => void openUrl('https://account.ely.by/register').catch(() => undefined)}
                  >
                    Create free account
                  </button>
                </div>
                <div className="cm-hint">
                  Ely.by is a free account system with skins and capes. The launcher adds
                  authlib-injector on launch so online Ely.by servers work. Your password is
                  never saved.
                </div>
              </div>
            )}

            {tab === 'guest' && (
              <div className="acct-form">
                <div className="cm-field">
                  <label className="cm-label" htmlFor="acct-guest-name">
                    Guest name
                  </label>
                  <input
                    id="acct-guest-name"
                    className="cm-input"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Player"
                    maxLength={16}
                    onKeyDown={(e) => e.key === 'Enter' && !busy && void submitGuest()}
                  />
                  <div className="cm-hint">
                    3 to 16 characters: letters, numbers and _. No password needed.
                  </div>
                </div>
                <button
                  className="btn primary lg acct-mainbtn"
                  onClick={submitGuest}
                  disabled={busy || !guestName.trim()}
                >
                  {busy ? <span className="spinner" /> : <Icon name="user" size={16} />}
                  {busy ? 'Signing in…' : 'Continue as guest'}
                </button>
                <div className="cm-hint">
                  Guest accounts play offline and on offline servers. Premium servers need a
                  Microsoft account; Ely.by servers need an Ely.by account.
                </div>
              </div>
            )}

            {info && !error && <div className="cm-notice green-line">{info}</div>}
            {error && <div className="cm-notice red">{error}</div>}
          </div>

          {/* Saved accounts */}
          {saved.length > 0 && (
            <div className="acct-saved">
              <div className="cm-label">Saved accounts</div>
              <div className="acct-saved-list">
                {saved.map((a) => (
                  <div
                    key={a.id}
                    className={`acct-saved-row ${a.id === accounts.activeId ? 'on' : ''}`}
                  >
                    <span className="acct-now-av sm">{(a.name[0] ?? 'P').toUpperCase()}</span>
                    <div className="acct-now-text">
                      <b>{a.name}</b>
                      <span>{ACCOUNT_TYPE_LABEL[a.type]}</span>
                    </div>
                    {a.id === accounts.activeId ? (
                      <span className="acct-active-tag">
                        <Icon name="check" size={12} strokeWidth={2.6} />
                        Active
                      </span>
                    ) : (
                      <button
                        className="btn sm"
                        onClick={() => void switchTo(a.id)}
                        disabled={switchBusy === a.id}
                      >
                        {switchBusy === a.id ? 'Switching…' : 'Use'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="cm-foot">
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
