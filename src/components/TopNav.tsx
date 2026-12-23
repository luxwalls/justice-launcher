import { useEffect, useRef, useState } from 'react';
import type { Page, Profile } from '../lib/types';
import { findDesign } from '../lib/wardrobe';
import { Icon, type IconName } from './Icons';

interface TopNavProps {
  page: Page;
  onPage: (p: Page) => void;
  profile: Profile;
  onSettings: () => void;
  onEditProfile: () => void;
}

const TABS: { id: Page; label: string; icon: IconName }[] = [
  { id: 'play', label: 'Play', icon: 'play' },
  { id: 'instances', label: 'Instances', icon: 'layers' },
  { id: 'mods', label: 'Mods', icon: 'puzzle' },
  { id: 'skins', label: 'Skins', icon: 'user' },
];

export function TopNav({ page, onPage, profile, onSettings, onEditProfile }: TopNavProps) {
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

  const initial = (profile.name.trim()[0] ?? 'P').toUpperCase();
  const faceUrl = profile.name.trim()
    ? `https://mc-heads.net/avatar/${encodeURIComponent(profile.name.trim())}/64`
    : '';
  const [faceOk, setFaceOk] = useState(true);
  const cape = findDesign(profile.capeId);

  useEffect(() => setFaceOk(true), [profile.name]);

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
            <span>{profile.name || 'Player'}</span>
            <Icon name="chevron" size={12} />
          </button>

          {open && (
            <div className="acct-pop">
              <div className="ap-head">
                <span className="ap-title">Profile</span>
                <span className="ap-badge">Offline</span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Username</span>
                <span className="ap-v">{profile.name || 'Player'}</span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Skin model</span>
                <span className="ap-v">{profile.model === 'slim' ? 'Slim (Alex)' : 'Classic (Steve)'}</span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Cape</span>
                <span className="ap-v">{cape ? cape.name : 'None'}</span>
              </div>
              <div className="ap-row">
                <span className="ap-k">Account type</span>
                <span className="ap-v">Offline profile</span>
              </div>
              <button
                className="ap-edit"
                onClick={() => {
                  setOpen(false);
                  onEditProfile();
                }}
              >
                <Icon name="user" size={14} />
                Edit profile, skin and cape
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
