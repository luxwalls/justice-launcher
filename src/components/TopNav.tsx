import { useEffect, useRef, useState } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  ACCOUNT_TYPE_SHORT,
  type Account,
  type AccountStore,
  type Page,
  type Profile,
} from '../lib/types';
import { findDesign } from '../lib/wardrobe';
import { Icon, type IconName } from './Icons';

interface TopNavProps {
  page: Page;
  onPage: (p: Page) => void;
  profile: Profile;
  account: Account | null;
  accounts: AccountStore;
  onSettings: () => void;
  onEditProfile: () => void;
  onAccounts: () => void;
  onSelectAccount: (id: string) => void;
  onSignOut: (account: Account) => void;
}

const TABS: { id: Page; label: string; icon: IconName }[] = [
  { id: 'play', label: 'Play', icon: 'play' },
  { id: 'instances', label: 'Instances', icon: 'layers' },
  { id: 'mods', label: 'Mods', icon: 'puzzle' },
  { id: 'skins', label: 'Skins', icon: 'user' },
];

export function TopNav({
  page,
  onPage,
  profile,
  account,
  accounts,
  onSettings,
  onEditProfile,
  onAccounts,
  onSelectAccount,
  onSignOut,
}: TopNavProps) {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const shownName = account?.name || profile.name || 'Player';
  const initial = (shownName.trim()[0] ?? 'P').toUpperCase();
  const faceUrl = shownName.trim()
    ? `https://mc-heads.net/avatar/${encodeURIComponent(shownName.trim())}/64`
    : '';
  const [faceOk, setFaceOk] = useState(true);
  const cape = findDesign(profile.capeId);
  const others = accounts.accounts.filter((a) => a.id !== accounts.activeId);

  useEffect(() => setFaceOk(true), [shownName]);

  return (
    <div id="topnav">
      <div className="tn-brand">
        <img className="tn-logo" src="/logo.png" alt="" />
        <span className="tn-wordmark">Justice</span>
      </div>

      <div className="tn-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tn-tab ${page === t.id ? 'active' : ''}`}
            onClick={() => onPage(t.id)}
          >
            <Icon name={t.icon} size={15} strokeWidth={t.icon === 'play' ? 0 : 1.9} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="tn-right">
        <button className="tn-icon-btn tn-settings-btn" onClick={onSettings} title="Settings">
          <Icon name="settings" size={18} />
        </button>

        <div className="tn-acct-wrap" ref={popRef}>
          <button className="tn-acct" onClick={() => setOpen((v) => !v)}>
            {faceOk && faceUrl ? (
              <img
                className="tn-av-img"
                src={faceUrl}
                alt=""
                onError={() => setFaceOk(false)}
              />
            ) : (
              <span className="tn-av">{initial}</span>
            )}
            <span>{shownName}</span>
            <Icon name="chevron" size={12} />
          </button>

          {open && (
            <div className="acct-pop">
              <div className="ap-head">
                <span className="ap-title">Account</span>
                <span className={`ap-badge ${account ? account.type : 'guest'}`}>
                  {account ? ACCOUNT_TYPE_SHORT[account.type] : 'Not signed in'}
                </span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Player</span>
                <span className="ap-v">{shownName}</span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Sign-in</span>
                <span className="ap-v">
                  {account ? ACCOUNT_TYPE_LABEL[account.type] : 'Offline profile'}
                </span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Cape</span>
                <span className="ap-v">{cape ? cape.name : 'None'}</span>
              </div>

              {others.length > 0 && (
                <div className="ap-others">
                  <span className="ap-others-lbl">Other accounts</span>
                  {others.map((a) => (
                    <button
                      key={a.id}
                      className="ap-other"
                      onClick={() => {
                        onSelectAccount(a.id);
                        setOpen(false);
                      }}
                    >
                      <span className="ap-other-av">{(a.name[0] ?? 'P').toUpperCase()}</span>
                      <span className="ap-other-name">{a.name}</span>
                      <span className="ap-other-type">{ACCOUNT_TYPE_SHORT[a.type]}</span>
                    </button>
                  ))}
                </div>
              )}

              <button
                className="ap-edit"
                onClick={() => {
                  setOpen(false);
                  onAccounts();
                }}
              >
                <Icon name={account ? 'refresh' : 'user'} size={14} />
                {account ? 'Switch or add account' : 'Sign in to an account'}
              </button>

              {account && (
                <button
                  className="ap-signout"
                  onClick={() => {
                    setOpen(false);
                    onSignOut(account);
                  }}
                >
                  <Icon name="x" size={13} />
                  Sign out of {account.name}
                </button>
              )}

              <button
                className="ap-edit secondary"
                onClick={() => {
                  setOpen(false);
                  onEditProfile();
                }}
              >
                <Icon name="image" size={14} />
                Edit skin and cape
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
